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
  type PanelContext
} from 'orca'
import type { BotCard, GroupCard, MailItem, MailStatus, OpenTarget, Snapshot, WorkerRow } from './model'

type Filter = MailStatus

const snapshot = atom<Snapshot | null>(null)
const filter = atom<Filter>('needs-you')
const feedback = atom<string | null>(null)

async function refreshSnapshot(): Promise<void> {
  try {
    set(snapshot, await plugin.request('captain.snapshot'))
  } catch (error) {
    set(feedback, error instanceof Error ? error.message : '讀取失敗')
  }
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
export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('captain.changed', () => void refreshSnapshot()))
  void refreshSnapshot()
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
            terminalId: worker.terminalId,
            botName: worker.botName
          })
        }
      >
        {worker.title}
      </Button>
    </Row>
  )
}

function MemberLine({ bot }: { bot: BotCard }) {
  return (
    <Stack gap="xs">
      <Row gap="xs" align="center">
        {bot.avatar ? (
          <Image src={bot.avatar} alt={bot.name} size="xs" rounded />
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

function GroupBlock({ group }: { group: GroupCard }) {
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
          <MemberLine key={bot.id} bot={bot} />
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
      onPress={() => openTarget({ kind: 'bot', botName: item.botName })}
    />
  )
}

export default function Panel() {
  const data = read(snapshot)
  const current = read(filter)
  const note = read(feedback)

  if (!data) {
    return (
      <Stack gap="sm">
        <Heading level={2}>船長室</Heading>
        <Text muted>讀取中…</Text>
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
          data.groups.map((group) => <GroupBlock key={group.id} group={group} />)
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
          <Badge tone="danger">{waiting}</Badge>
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
