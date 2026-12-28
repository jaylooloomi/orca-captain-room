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
  ['en', new Map([
    ['pluginsMissing', "Plugin list unavailable"],
    ['pluginMissing', "CaptainRoom not found. Check installation and enable it."],
    ['cliMissing', "Orca command missing"],
    ['cliTimeout', "Orca command timed out"],
    ['superseded', "Another target selected"],
    ['panelFailed', "Orca could not open the CaptainRoom panel"],
    ['cliInvalid', "Invalid response from the Orca command"],
    ['cliCancelled', "Orca command cancelled"],
  ])],
  ['zh', new Map([
    ['pluginsMissing', "无法获取插件列表"],
    ['pluginMissing', "找不到船长室插件，请确认已安装并启用"],
    ['cliMissing', "找不到 orca 命令"],
    ['cliTimeout', "orca 命令超时"],
    ['superseded', "已选择其他目标"],
    ['panelFailed', "Orca 无法打开船长室面板"],
    ['cliInvalid', "Orca 命令返回了无效数据"],
    ['cliCancelled', "Orca 命令已取消"],
  ])],
  ['zh-Hant', new Map([
    ['pluginsMissing', "查不到外掛清單"],
    ['pluginMissing', "查不到船長室外掛，請確認外掛已安裝並啟用"],
    ['cliMissing', "找不到 orca 指令"],
    ['cliTimeout', "orca 指令逾時"],
    ['superseded', "已改選其他目標"],
    ['panelFailed', "Orca 無法開啟船長室面板"],
    ['cliInvalid', "Orca 指令傳回的資料格式不正確"],
    ['cliCancelled', "Orca 指令已取消"],
  ])],
  ['ko', new Map([
    ['pluginsMissing', "플러그인 목록 없음"],
    ['pluginMissing', "선장실 설치 및 활성화 여부를 확인하세요"],
    ['cliMissing', "orca 명령 없음"],
    ['cliTimeout', "orca 명령 시간 초과"],
    ['superseded', "다른 대상 선택됨"],
    ['panelFailed', "Orca에서 선장실 패널을 열 수 없습니다"],
    ['cliInvalid', "Orca 명령 응답 형식이 잘못되었습니다"],
    ['cliCancelled', "Orca 명령이 취소되었습니다"],
  ])],
  ['ja', new Map([
    ['pluginsMissing', "プラグイン一覧を取得できません"],
    ['pluginMissing', "船長室のインストールと有効化を確認してください"],
    ['cliMissing', "orca コマンドなし"],
    ['cliTimeout', "orca コマンドがタイムアウト"],
    ['superseded', "別の対象が選択されました"],
    ['panelFailed', "Orca で船長室パネルを開けませんでした"],
    ['cliInvalid', "Orca コマンドの応答形式が不正です"],
    ['cliCancelled', "Orca コマンドがキャンセルされました"],
  ])],
  ['es', new Map([
    ['pluginsMissing', "Lista de complementos no disponible"],
    ['pluginMissing', "Comprueba que CaptainRoom esté instalado y activado"],
    ['cliMissing', "Falta el comando orca"],
    ['cliTimeout', "Tiempo de espera agotado para orca"],
    ['superseded', "Otro destino seleccionado"],
    ['panelFailed', "Orca no pudo abrir el panel de CaptainRoom"],
    ['cliInvalid', "Respuesta no válida del comando de Orca"],
    ['cliCancelled', "Comando de Orca cancelado"],
  ])],
  ['fr', new Map([
    ['pluginsMissing', "Liste des extensions indisponible"],
    ['pluginMissing', "Vérifiez que CaptainRoom est installé et activé"],
    ['cliMissing', "Commande orca introuvable"],
    ['cliTimeout', "Délai de commande orca dépassé"],
    ['superseded', "Autre cible sélectionnée"],
    ['panelFailed', "Orca n’a pas pu ouvrir le panneau CaptainRoom"],
    ['cliInvalid', "Réponse incorrecte de la commande Orca"],
    ['cliCancelled', "Commande Orca annulée"],
  ])],
  ['pt', new Map([
    ['pluginsMissing', "Lista de plugins indisponível"],
    ['pluginMissing', "Verifique se o CaptainRoom está instalado e ativo"],
    ['cliMissing', "Comando orca não encontrado"],
    ['cliTimeout', "Tempo do comando orca esgotado"],
    ['superseded', "Outro destino selecionado"],
    ['panelFailed', "O Orca não conseguiu abrir o painel do CaptainRoom"],
    ['cliInvalid', "Resposta inválida do comando do Orca"],
    ['cliCancelled', "Comando do Orca cancelado"],
  ])],
  ['ru', new Map([
    ['pluginsMissing', "Список плагинов недоступен"],
    ['pluginMissing', "Проверьте, установлен ли и включён CaptainRoom"],
    ['cliMissing', "Команда orca не найдена"],
    ['cliTimeout', "Истекло время команды orca"],
    ['superseded', "Выбрана другая цель"],
    ['panelFailed', "Orca не удалось открыть панель CaptainRoom"],
    ['cliInvalid', "Некорректный ответ команды Orca"],
    ['cliCancelled', "Команда Orca отменена"],
  ])],
  ['tr', new Map([
    ['pluginsMissing', "Eklenti listesi yok"],
    ['pluginMissing', "CaptainRoom kurulumunu ve etkinliğini kontrol edin"],
    ['cliMissing', "orca komutu bulunamadı"],
    ['cliTimeout', "orca komutu zaman aşımına uğradı"],
    ['superseded', "Başka hedef seçildi"],
    ['panelFailed', "Orca, CaptainRoom panelini açamadı"],
    ['cliInvalid', "Orca komutundan geçersiz yanıt"],
    ['cliCancelled', "Orca komutu iptal edildi"],
  ])],
  ['de', new Map([
    ['pluginsMissing', "Pluginliste nicht verfügbar"],
    ['pluginMissing', "Installation und Aktivierung von CaptainRoom prüfen"],
    ['cliMissing', "orca-Befehl fehlt"],
    ['cliTimeout', "Zeitüberschreitung beim orca-Befehl"],
    ['superseded', "Anderes Ziel gewählt"],
    ['panelFailed', "Orca konnte das CaptainRoom-Panel nicht öffnen"],
    ['cliInvalid', "Ungültige Antwort des Orca-Befehls"],
    ['cliCancelled', "Orca-Befehl abgebrochen"],
  ])],
])

export function commandText(locale: string, code: string) {
  const errors = commandErrors.get(locale) ?? commandErrors.get('en')!
  return errors.get(code) ?? statusAction(locale, code === 'panelOpened')
}
