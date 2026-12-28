const labels = new Map([
  ['en', ['Needs you', 'incomplete data', 'old']],
  ['zh', ['等你', '数据不完整', '数据旧']],
  ['zh-Hant', ['等你', '資料不完整', '資料舊']],
  ['ko', ['답장', '데이터 불완전', '이전']],
  ['ja', ['要返信', 'データ不足', '旧']],
  ['es', ['Responder', 'datos incompletos', 'anterior']],
  ['fr', ['Répondre', 'données incomplètes', 'ancien']],
  ['pt', ['Responder', 'dados incompletos', 'antigo']],
  ['ru', ['Ответить', 'неполные данные', 'устар.']],
  ['tr', ['Yanıtla', 'eksik veri', 'eski']],
  ['de', ['Antwort', 'Daten unvollständig', 'alt']]
])
export function statusLabel(locale: string, state: string, n: number) {
  const [title, missing, stale] = labels.get(locale) ?? labels.get('en')!
  const note = state === 'unknown' ? missing : state === 'stale' ? stale : ''
  return title + ' ' + (state === 'unknown' ? '?' : n) +
    (!note ? '' : locale.startsWith('zh') ? '（' + note + '）' : ' (' + note + ')')
}

const actions = new Map([
  ['en', ['Open CaptainRoom', 'Opened', 'Could not open']],
  ['zh', ['打开船长室', '已打开', '无法打开']],
  ['zh-Hant', ['打開船長室', '已打開', '查不到或無法打開']],
  ['ko', ['선장실 열기', '열림', '열기 실패']],
  ['ja', ['船長室を開く', '開きました', '開けません']],
  ['es', ['Abrir CaptainRoom', 'Abierto', 'No se pudo abrir']],
  ['fr', ['Ouvrir CaptainRoom', 'Ouvert', 'Ouverture impossible']],
  ['pt', ['Abrir CaptainRoom', 'Aberto', 'Erro ao abrir']],
  ['ru', ['Открыть CaptainRoom', 'Открыто', 'Не удалось открыть']],
  ['tr', ['CaptainRoom aç', 'Açıldı', 'Açılamadı']],
  ['de', ['CaptainRoom öffnen', 'Geöffnet', 'Öffnen fehlgeschlagen']]
])

export function statusAction(locale: string, result?: boolean) {
  const row = actions.get(locale) ?? actions.get('en')!
  return row[result === undefined ? 0 : result ? 1 : 2]
}
