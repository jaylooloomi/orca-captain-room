const labels = new Map([
  ['en', ['Needs you', 'incomplete data', 'old']],
  ['zh', ['等你', '数据不完整', '数据旧']],
  ['zh-Hant', ['等你', '資料不完整', '資料舊']],
  ['ko', ['내 답장 필요', '데이터 불완전', '이전']],
  ['ja', ['要返信', 'データ不足', '旧']],
  ['es', ['Debo responder', 'datos incompletos', 'anterior']],
  ['fr', ['À moi de répondre', 'données incomplètes', 'ancien']],
  ['pt', ['Preciso responder', 'dados incompletos', 'antigo']],
  ['ru', ['Ждут моего ответа', 'неполные данные', 'устар.']],
  ['tr', ['Yanıtım gerekiyor', 'eksik veri', 'eski']],
  ['de', ['Antwort von mir nötig', 'Daten unvollständig', 'alt']]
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

export function supportedLanguage(value: unknown): value is string {
  return typeof value === 'string' && labels.has(value)
}

export function startupLanguage(saved: unknown, system = () => Intl.DateTimeFormat().resolvedOptions().locale) {
  if (supportedLanguage(saved)) return saved
  try {
    const tag = system().toLowerCase().replaceAll('_', '-')
    if (/^zh-(tw|hk|mo|hant)($|-)/.test(tag)) return 'zh-Hant'
    const base = tag.split('-')[0]
    if (labels.has(base)) return base
  } catch { /* Intl unavailable */ }
  return 'en'
}

// Command results are displayed by Orca even when the HTML panel cannot open.
const commandErrors = new Map([
  ['en', ['Plugin list unavailable', 'CaptainRoom not found. Check installation and enable it.', 'Orca command missing', 'Orca command timed out', 'Another target selected']],
  ['zh', ['无法获取插件列表', '找不到船长室插件，请确认已安装并启用', '找不到 orca 命令', 'orca 命令超时', '已选择其他目标']],
  ['zh-Hant', ['查不到外掛清單', '查不到船長室外掛，請確認外掛已安裝並啟用', '找不到 orca 指令', 'orca 指令逾時', '已改選其他目標']],
  ['ko', ['플러그인 목록 없음', '선장실 설치 및 활성화 여부를 확인하세요', 'orca 명령 없음', 'orca 명령 시간 초과', '다른 대상 선택됨']],
  ['ja', ['プラグイン一覧を取得できません', '船長室のインストールと有効化を確認してください', 'orca コマンドなし', 'orca コマンドがタイムアウト', '別の対象が選択されました']],
  ['es', ['Lista de complementos no disponible', 'Comprueba que CaptainRoom esté instalado y activado', 'Falta el comando orca', 'Tiempo de espera agotado para orca', 'Otro destino seleccionado']],
  ['fr', ['Liste des extensions indisponible', 'Vérifiez que CaptainRoom est installé et activé', 'Commande orca introuvable', 'Délai de commande orca dépassé', 'Autre cible sélectionnée']],
  ['pt', ['Lista de plugins indisponível', 'Verifique se o CaptainRoom está instalado e ativo', 'Comando orca não encontrado', 'Tempo do comando orca esgotado', 'Outro destino selecionado']],
  ['ru', ['Список плагинов недоступен', 'Проверьте, установлен ли и включён CaptainRoom', 'Команда orca не найдена', 'Истекло время команды orca', 'Выбрана другая цель']],
  ['tr', ['Eklenti listesi yok', 'CaptainRoom kurulumunu ve etkinliğini kontrol edin', 'orca komutu bulunamadı', 'orca komutu zaman aşımına uğradı', 'Başka hedef seçildi']],
  ['de', ['Pluginliste nicht verfügbar', 'Installation und Aktivierung von CaptainRoom prüfen', 'orca-Befehl fehlt', 'Zeitüberschreitung beim orca-Befehl', 'Anderes Ziel gewählt']]
])

export function commandText(locale: string, code: string) {
  const index = ['pluginsMissing','pluginMissing','cliMissing','cliTimeout','superseded'].indexOf(code)
  return (commandErrors.get(locale) ?? commandErrors.get('en')!)[index] ??
    statusAction(locale, code === 'panelOpened')
}
