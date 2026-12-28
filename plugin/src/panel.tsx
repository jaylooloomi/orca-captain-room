// CaptainRoom panel (試驗版): group mode only. Groups → member bots → their workers, plus a
// mail-style list. All data comes from the worker; this file only draws and sends clicks.
import {
  atom,
  Badge,
  Button,
  Callout,
  EmptyState,
  Heading,
  Image,
  List,
  ListItem,
  plugin,
  read,
  Row,
  set,
  Stack,
  Text,
  update,
  type PanelContext
} from 'orca'
import type { BotCard, GroupCard, MailItem, MailStatus, OpenTarget, Snapshot, WorkerRow } from './model'
import { singleFlight } from './single-flight'

/** The open panel sends a heartbeat this often. The worker treats five minutes of silence as closed. */
const HEARTBEAT_MS = 60_000
/** The worker sends a picture only if its file is at most ~760 KB (the 1 MiB answer limit, base64 included). */
const AVATAR_TOO_LARGE_NOTICE = '有一張頭像檔案太大（上限約 760 KB），無法顯示'
const AVATAR_UNAVAILABLE_NOTICE = '頭像暫時讀不到，稍後會再試'
const AVATAR_MISSING_NOTICE = '頭像檔案找不到，稍後會再試'

/** A failed snapshot read is tried again after 5, 10, 20, 40, then 60 seconds, until one works. */
const SNAPSHOT_RETRY_SECONDS = [5, 10, 20, 40, 60]

const snapshot = atom<Snapshot | null>(null)
/** The worker's snapshot version for the copy shown; a heartbeat that reports another one means a fresh read. */
const snapshotVersion = atom<number | null>(null)
/** The last failed snapshot read, with the wait before the next try. Cleared by the first success. */
const loadError = atom<{ message: string; seconds: number } | null>(null)
const filter = atom<MailStatus>('needs-you')
const feedback = atom<string | null>(null)
/** Pictures that are missing or cannot be read right now, by avatar key: each clears only when its own picture comes back. */
const pictureProblems = atom<Record<string, 'missing' | 'unavailable'>>({})
/** avatarKey → data URL (or null when there is no picture to show). */
const avatars = atom<Record<string, string | null>>({})
/** Keys with a request in flight or done. A failed request is removed so the next refresh retries it. */
const requestedAvatars = new Set<string>()

/**
 * One refresh at a time. Requests made while one runs (for example, two opens in a row) share one
 * more run after it, so the panel never fires the same fetch twice at once.
 */
const refreshSnapshot = singleFlight(async () => {
  try {
    const data = await plugin.request('captain.snapshot')
    clearSnapshotRetry()
    set(snapshot, data)
    set(snapshotVersion, versionOf(data))
    set(loadError, null)
    prunePictureProblems(data)
    await loadAvatars(data)
  } catch (error) {
    const seconds = SNAPSHOT_RETRY_SECONDS[Math.min(retryStep, SNAPSHOT_RETRY_SECONDS.length - 1)]
    retryStep++
    set(loadError, { message: error instanceof Error ? error.message : '讀取失敗', seconds })
    scheduleSnapshotRetry(seconds)
  }
})

/** Index into SNAPSHOT_RETRY_SECONDS for the next failure; reset by a success. */
let retryStep = 0
let retryTimer: ReturnType<typeof setTimeout> | null = null

function clearSnapshotRetry(): void {
  retryStep = 0
  if (retryTimer !== null) clearTimeout(retryTimer)
  retryTimer = null
}

/** Whether the panel is mounted; a request that fails after unmount must not leave a retry timer behind. */
let mounted = false

function scheduleSnapshotRetry(seconds: number): void {
  if (!mounted) return
  if (retryTimer !== null) clearTimeout(retryTimer)
  retryTimer = setTimeout(() => {
    retryTimer = null
    void refreshSnapshot()
  }, seconds * 1000)
}

function versionOf(data: Snapshot): number | null {
  const version = (data as Snapshot & { version?: unknown }).version
  return typeof version === 'number' ? version : null
}

/** A picture notice is dropped when its avatar key is no longer in the snapshot (the bot or its picture changed). */
function prunePictureProblems(data: Snapshot): void {
  const keys = new Set<string>()
  for (const group of data.groups) for (const member of group.members) if (member.avatarKey) keys.add(member.avatarKey)
  update(pictureProblems, (m) => Object.fromEntries(Object.entries(m).filter(([key]) => keys.has(key))))
}

/**
 * Asks for each picture once, even when the same bot sits in several groups. A picture that is too
 * big to send gets a notice; a failed request is retried on the next refresh instead of being cached
 * as "no picture".
 */
async function loadAvatars(data: Snapshot): Promise<void> {
  const known = read(avatars)
  const wanted: { key: string; botId: string }[] = []
  for (const group of data.groups) {
    for (const member of group.members) {
      const key = member.avatarKey
      if (!key || key in known || requestedAvatars.has(key)) continue
      requestedAvatars.add(key)
      wanted.push({ key, botId: member.id })
    }
  }
  for (const { key, botId } of wanted) {
    try {
      const res = await plugin.request('captain.avatar', { botId })
      if (res.dataUrl === null && (res.reason === 'unavailable' || res.reason === 'missing')) {
        // A failure is not stored as "no picture": the next refresh asks again (the worker answers
        // from its own cache until its retry time). A missing or unavailable picture also gets a notice.
        requestedAvatars.delete(key)
        const reason: 'missing' | 'unavailable' = res.reason === 'unavailable' ? 'unavailable' : 'missing'
        update(pictureProblems, (m) => ({ ...m, [key]: reason }))
        continue
      }
      update(pictureProblems, (m) => withoutKey(m, key))
      update(avatars, (m) => ({ ...m, [key]: res.dataUrl }))
      if (res.reason === 'too-large') set(feedback, AVATAR_TOO_LARGE_NOTICE)
    } catch (error) {
      requestedAvatars.delete(key)
      set(feedback, error instanceof Error ? `頭像讀取失敗：${error.message}` : '頭像讀取失敗')
    }
  }
}

function withoutKey<T>(m: Record<string, T>, key: string): Record<string, T> {
  const next = { ...m }
  delete next[key]
  return next
}

/** The notice for pictures that are missing or unavailable now: a missing one is said first. */
function pictureNotice(problems: Record<string, 'missing' | 'unavailable'>): string | null {
  const kinds = Object.values(problems)
  if (kinds.includes('missing')) return AVATAR_MISSING_NOTICE
  if (kinds.includes('unavailable')) return AVATAR_UNAVAILABLE_NOTICE
  return null
}

async function openTarget(target: OpenTarget): Promise<void> {
  try {
    const result = await plugin.request('captain.open', target)
    set(feedback, result.message)
  } catch (error) {
    set(feedback, error instanceof Error ? error.message : '打開失敗')
  }
}

/** Runs once before the first render. The worker pushes `captain.changed` after each refresh. */
export function setup(ctx: PanelContext): () => void {
  mounted = true
  retryStep = 0
  ctx.subscriptions.push(plugin.on('captain.changed', () => void refreshSnapshot()))
  const beat = setInterval(() => {
    plugin
      .request('captain.heartbeat')
      .then((reply) => {
        // A different version means a change notification was missed: read the snapshot again.
        const version = (reply as { version?: unknown } | null)?.version
        if (typeof version === 'number' && version !== read(snapshotVersion)) {
          void refreshSnapshot()
          return
        }
        // Otherwise a picture that is still missing or unreadable is asked for again (the worker answers
        // from its own backoff until the retry time, so this costs no process).
        const current = read(snapshot)
        if (current && Object.keys(read(pictureProblems)).length > 0) void loadAvatars(current)
      })
      .catch((error: unknown) => {
        set(feedback, error instanceof Error ? `心跳失敗：${error.message}` : '心跳失敗')
      })
  }, HEARTBEAT_MS)
  void refreshSnapshot()
  return () => {
    mounted = false
    clearInterval(beat)
    clearSnapshotRetry()
  }
}

const stateLabel = (state: WorkerRow['state']): string =>
  state === 'working' ? '進行中' : state === 'done' ? '已完成' : '等你'

function WorkerLine({ worker }: { worker: WorkerRow }) {
  return (
    <Row gap="xs" align="center">
      <Text size="xs" muted>
        {stateLabel(worker.state)}
      </Text>
      <Button
        variant="ghost"
        size="xs"
        icon={worker.state === 'working' ? 'play' : 'bell'}
        onPress={() =>
          openTarget({
            kind: 'worker',
            sessionId: worker.sessionId,
            worktreeId: worker.worktreeId,
            botName: worker.botName
          })
        }
      >
        {worker.title}
      </Button>
    </Row>
  )
}

function MemberLine({ bot, picture }: { bot: BotCard; picture: string | null }) {
  return (
    <Stack gap="xs">
      <Row gap="xs" align="center">
        {picture ? (
          <Image src={picture} alt={bot.name} size="xs" rounded />
        ) : (
          <Badge tone="neutral">{bot.name.slice(0, 1)}</Badge>
        )}
        <Button
          variant="ghost"
          size="sm"
          disabled={!bot.reachable}
          onPress={() => openTarget({ kind: 'bot', botName: bot.name })}
        >
          {bot.name}
        </Button>
      </Row>
      <Stack gap="xs">
        {bot.workers.map((worker) => (
          <WorkerLine key={worker.key} worker={worker} />
        ))}
      </Stack>
    </Stack>
  )
}

function GroupBlock({ group, pictures }: { group: GroupCard; pictures: Record<string, string | null> }) {
  return (
    <Stack gap="xs">
      <Button
        variant="outline"
        size="sm"
        icon="folder"
        onPress={() =>
          openTarget({ kind: 'group', folderWorkspaceId: group.folderWorkspaceId, name: group.name })
        }
      >
        {group.name}
      </Button>
      <Stack gap="sm">
        {group.members.map((bot) => (
          <MemberLine
            key={bot.id}
            bot={bot}
            picture={bot.avatarKey ? (pictures[bot.avatarKey] ?? null) : null}
          />
        ))}
      </Stack>
    </Stack>
  )
}

function MailRow({ item }: { item: MailItem }) {
  return (
    <ListItem
      title={item.text}
      description={`${item.botName} · ${item.status === 'needs-you' ? '等你回覆' : '進行中'}`}
      onPress={() =>
        item.open ? void openTarget(item.open) : set(feedback, '這一列沒有可打開的目標')
      }
    />
  )
}

export default function Panel() {
  const data = read(snapshot)
  const current = read(filter)
  const failed = read(loadError)
  const note = failed
    ? `讀取失敗：${failed.message}（${failed.seconds} 秒後再試）`
    : (read(feedback) ?? pictureNotice(read(pictureProblems)))
  const pictures = read(avatars)

  if (!data) {
    return (
      <Stack gap="sm">
        <Heading level={2}>船長室</Heading>
        {/* With no data, a failure is the only thing to say: the panel must not stay on "loading". */}
        {failed ? <Text>{note}</Text> : <Text muted>讀取中…</Text>}
      </Stack>
    )
  }

  const waiting = data.waiting
  const mail = data.mail.filter((m) => m.status === current)

  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Heading level={2}>船長室</Heading>
        <Badge tone="neutral">試驗版</Badge>
      </Row>

      {data.notice ? <Callout tone="warning">{data.notice}</Callout> : null}
      {note ? <Text size="xs" muted>{note}</Text> : null}

      <Stack gap="sm">
        <Heading level={3}>部門</Heading>
        {data.groups.length === 0 ? (
          <EmptyState title="沒有部門" description="查不到群組資料，或還沒有群組。" />
        ) : (
          data.groups.map((group) => <GroupBlock key={group.id} group={group} pictures={pictures} />)
        )}
        {data.unassigned.length > 0 ? (
          <Stack gap="xs">
            <Text size="sm" weight="medium">
              未標示 Bot
            </Text>
            {data.unassigned.map((worker) => (
              <WorkerLine key={worker.key} worker={worker} />
            ))}
          </Stack>
        ) : null}
      </Stack>

      <Stack gap="sm">
        <Row gap="xs" align="center">
          <Button
            size="sm"
            variant={current === 'needs-you' ? 'solid' : 'ghost'}
            onPress={() => set(filter, 'needs-you')}
          >
            等我回覆
          </Button>
          {data.countStatus === 'unknown' ? (
            <Badge tone="neutral">?</Badge>
          ) : data.countStatus === 'stale' ? (
            <Badge tone="neutral">{`${waiting}（舊）`}</Badge>
          ) : waiting > 0 ? (
            <Badge tone="danger">{waiting}</Badge>
          ) : null}
          <Button
            size="sm"
            variant={current === 'in-progress' ? 'solid' : 'ghost'}
            onPress={() => set(filter, 'in-progress')}
          >
            進行中
          </Button>
        </Row>
        {mail.length === 0 ? (
          <EmptyState title="沒有項目" />
        ) : (
          <List label="信箱">
            {mail.map((item) => (
              <MailRow key={item.key} item={item} />
            ))}
          </List>
        )}
      </Stack>
    </Stack>
  )
}
