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

// Duet channel: notification title, what the terminal is waiting for, and failures the person can fix.
// Order: title, trust, consent, spawn, missing, old, noWorkspace, workspaceMissing, workspaceAmbiguous, openFailed
const duetKeys = ['title', 'trust', 'consent', 'spawn', 'missing', 'old', 'noWorkspace', 'workspaceMissing', 'workspaceAmbiguous', 'openFailed']
const duetTexts = new Map([
  ["en", ["Duet channel", "The terminal asks whether to trust this folder. Type y and press Enter.", "The terminal asks whether to turn on Remote Control. Type y and press Enter (asked once).", "The terminal asks for a spawn mode. Type 1 (same-dir) and press Enter.", "The claude command was not found. Install Claude Code first.", "This Claude Code cannot use remote-control --settings. Update to v2.1.332 or later.", "A workspace is required. Choose one in CaptainRoom settings.", "Workspace not found. Choose another in CaptainRoom settings.", "Multiple workspaces have this name. Rename one in Orca or choose a unique name in CaptainRoom settings.", "The Duet channel could not start."]],
  ["zh", ["Duet 通道", "终端在问是否信任这个文件夹，请输入 y 并按 Enter。", "终端在问是否开启 Remote Control，请输入 y 并按 Enter（只问一次）。", "终端在问 spawn mode，请输入 1（same-dir）并按 Enter。", "找不到 claude 命令，请先安装 Claude Code。", "这版 Claude Code 不支持 remote-control --settings，请更新到 v2.1.332 以上。", "请在船长室设置中选择工作区，这是必填项。", "找不到工作区，请在船长室设置中重新选择。", "工作区重名。请在 Orca 改名，或在船长室设置中选择名称唯一的工作区。", "Duet 通道无法启动。"]],
  ["zh-Hant", ["Duet 通道", "終端機在問要不要信任這個資料夾，請輸入 y 按 Enter。", "終端機在問要不要開啟 Remote Control，請輸入 y 按 Enter（只問一次）。", "終端機在問 spawn mode，請輸入 1（same-dir）按 Enter。", "找不到 claude 指令，請先安裝 Claude Code。", "這版 Claude Code 不支援 remote-control --settings，請更新到 v2.1.332 以上。", "請到船長室設定選擇工作區，這是必填項目。", "找不到這個工作區，請到船長室設定重新選擇。", "有多個工作區同名。請在 Orca 改名，或到船長室設定選擇名稱唯一的工作區。", "Duet 通道無法啟動。"]],
  ["ko", ["Duet 채널", "터미널이 이 폴더를 신뢰할지 묻습니다. y를 입력하고 Enter를 누르세요.", "터미널이 Remote Control을 켤지 묻습니다. y를 입력하고 Enter를 누르세요(한 번만).", "터미널이 spawn mode를 묻습니다. 1(same-dir)을 입력하고 Enter를 누르세요.", "claude 명령을 찾을 수 없습니다. 먼저 Claude Code를 설치하세요.", "이 Claude Code는 remote-control --settings를 지원하지 않습니다. v2.1.332 이상으로 업데이트하세요.", "선장실 설정에서 필수 작업 공간을 선택하세요.", "작업 공간이 없습니다. 선장실 설정에서 다시 선택하세요.", "같은 이름의 작업 공간이 여러 개입니다. Orca에서 이름을 바꾸거나 선장실 설정에서 고유한 이름을 선택하세요.", "Duet 채널을 시작할 수 없습니다."]],
  ["ja", ["Duet チャネル", "ターミナルがこのフォルダーを信頼するか尋ねています。y を入力して Enter を押してください。", "ターミナルが Remote Control を有効にするか尋ねています。y を入力して Enter を押してください（初回のみ）。", "ターミナルが spawn mode を尋ねています。1（same-dir）を入力して Enter を押してください。", "claude コマンドが見つかりません。先に Claude Code をインストールしてください。", "この Claude Code は remote-control --settings に対応していません。v2.1.332 以降に更新してください。", "船長室の設定でワークスペースを選んでください。選択は必須です。", "ワークスペースが見つかりません。船長室の設定で選び直してください。", "同名のワークスペースがあります。Orca で名前を変えるか、船長室の設定で重複しない名前を選んでください。", "Duet チャネルを開始できません。"]],
  ["es", ["Canal Duet", "La terminal pregunta si confiar en esta carpeta. Escribe y y pulsa Intro.", "La terminal pregunta si activar Remote Control. Escribe y y pulsa Intro (solo una vez).", "La terminal pide un spawn mode. Escribe 1 (same-dir) y pulsa Intro.", "No se encontró el comando claude. Instala Claude Code primero.", "Este Claude Code no admite remote-control --settings. Actualiza a v2.1.332 o posterior.", "Elige un espacio de trabajo en los ajustes de CaptainRoom. Es obligatorio.", "No se encuentra el espacio. Elige otro en los ajustes de CaptainRoom.", "Hay espacios con el mismo nombre. Cambia el nombre en Orca o elige uno único en los ajustes de CaptainRoom.", "No se pudo iniciar el canal Duet."]],
  ["fr", ["Canal Duet", "Le terminal demande s’il faut faire confiance à ce dossier. Tapez y puis Entrée.", "Le terminal demande s’il faut activer Remote Control. Tapez y puis Entrée (une seule fois).", "Le terminal demande un spawn mode. Tapez 1 (same-dir) puis Entrée.", "Commande claude introuvable. Installez d’abord Claude Code.", "Ce Claude Code ne prend pas en charge remote-control --settings. Passez à la v2.1.332 ou plus.", "Choisissez un espace de travail dans les paramètres de CaptainRoom. Ce choix est obligatoire.", "Espace introuvable. Choisissez-en un autre dans les paramètres de CaptainRoom.", "Plusieurs espaces portent ce nom. Renommez-les dans Orca ou choisissez un nom unique dans les paramètres de CaptainRoom.", "Impossible de démarrer le canal Duet."]],
  ["pt", ["Canal Duet", "O terminal pergunta se deve confiar nesta pasta. Digite y e pressione Enter.", "O terminal pergunta se deve ativar o Remote Control. Digite y e pressione Enter (só uma vez).", "O terminal pede um spawn mode. Digite 1 (same-dir) e pressione Enter.", "Comando claude não encontrado. Instale o Claude Code primeiro.", "Este Claude Code não aceita remote-control --settings. Atualize para v2.1.332 ou mais.", "Escolha um espaço de trabalho nas configurações do CaptainRoom. É obrigatório.", "Espaço não encontrado. Escolha outro nas configurações do CaptainRoom.", "Há espaços com o mesmo nome. Renomeie no Orca ou escolha um nome único nas configurações do CaptainRoom.", "Não foi possível iniciar o canal Duet."]],
  ["ru", ["Канал Duet", "Терминал спрашивает, доверять ли этой папке. Введите y и нажмите Enter.", "Терминал спрашивает, включить ли Remote Control. Введите y и нажмите Enter (один раз).", "Терминал спрашивает spawn mode. Введите 1 (same-dir) и нажмите Enter.", "Команда claude не найдена. Сначала установите Claude Code.", "Эта версия Claude Code не поддерживает remote-control --settings. Обновите до v2.1.332 или новее.", "Выберите обязательное рабочее пространство в настройках CaptainRoom.", "Пространство не найдено. Выберите другое в настройках CaptainRoom.", "Несколько пространств с таким именем. Переименуйте их в Orca или выберите уникальное имя в настройках CaptainRoom.", "Не удалось запустить канал Duet."]],
  ["tr", ["Duet kanalı", "Terminal bu klasöre güvenilip güvenilmeyeceğini soruyor. y yazıp Enter’a basın.", "Terminal Remote Control’ün açılıp açılmayacağını soruyor. y yazıp Enter’a basın (bir kez).", "Terminal bir spawn mode soruyor. 1 (same-dir) yazıp Enter’a basın.", "claude komutu bulunamadı. Önce Claude Code’u kurun.", "Bu Claude Code remote-control --settings desteklemiyor. v2.1.332 veya üstüne güncelleyin.", "CaptainRoom ayarlarından bir çalışma alanı seçmeniz gerekir.", "Çalışma alanı bulunamadı. CaptainRoom ayarlarından başka bir alan seçin.", "Aynı adlı alanlar var. Orca’da yeniden adlandırın veya CaptainRoom ayarlarında benzersiz bir ad seçin.", "Duet kanalı başlatılamadı."]],
  ["de", ["Duet-Kanal", "Das Terminal fragt, ob es diesem Ordner vertrauen soll. y eingeben und Enter drücken.", "Das Terminal fragt, ob Remote Control eingeschaltet werden soll. y eingeben und Enter drücken (nur einmal).", "Das Terminal fragt nach einem spawn mode. 1 (same-dir) eingeben und Enter drücken.", "Befehl claude nicht gefunden. Zuerst Claude Code installieren.", "Dieses Claude Code unterstützt remote-control --settings nicht. Auf v2.1.332 oder neuer aktualisieren.", "Bitte in den CaptainRoom-Einstellungen einen Arbeitsbereich auswählen. Die Auswahl ist erforderlich.", "Arbeitsbereich nicht gefunden. In den CaptainRoom-Einstellungen einen anderen wählen.", "Mehrere Arbeitsbereiche heißen so. In Orca umbenennen oder in den CaptainRoom-Einstellungen einen eindeutigen Namen wählen.", "Der Duet-Kanal konnte nicht starten."]],
])

// Duet channel: messages the command palette and the panel show after an open or close.
// Order: duetNoticeKeys.
const duetNoticeKeys = ['noBoss', 'badBoss', 'shown', 'starting', 'closed', 'createUnknown', 'closing', 'stillThere', 'cannotCheck', 'createFailed', 'createNoId', 'recordFailed', 'openCancelled']
const duetNotices = new Map<string, string[]>([
  ['en', ['No boss bot is set. Pin a first mate, or set the Duet boss bot in CaptainRoom settings.', 'The boss bot name in CaptainRoom settings is not valid. Use 1 to 128 visible characters, with no line breaks.', 'Duet channel: showing its terminal.', 'Duet channel is starting.', 'Duet channel is closed.', 'The new terminal is not confirmed yet, so no second one is opened. Check the terminals in Orca and close any Duet terminal you do not need.', 'Closing, please wait.', 'Orca still lists this terminal, so it is not confirmed closed. Press Close first.', "Could not read Orca's terminal list. Nothing changed; try again later.", 'Orca refused to create the terminal. Nothing opened.', 'Orca said the terminal was created but gave no id. Check Orca, or press “I closed it in Orca”.', 'Could not save the channel record, so nothing opened. Try again.', 'Duet channel: the open was cancelled by a close during its checks. No terminal was created.']],
  ['zh', ['没有老板 Bot。请固定一位大副，或在船长室设置填写 Duet 老板 Bot。', '船长室设置里的老板 Bot 名称不合格。请用 1 到 128 个可见字符，不能换行。', 'Duet 通道：已显示它的终端。', 'Duet 通道正在启动。', 'Duet 通道已关闭。', '新终端尚未确认，所以不会再开第二个。请到 Orca 检查终端，关闭不需要的 Duet 终端。', '正在关闭，请稍等。', 'Orca 仍然列出这个终端，所以还不能确认已关闭。请先按“关闭”。', '无法读取 Orca 的终端列表。没有任何改变，请稍后再试。', 'Orca 拒绝创建终端，什么都没有打开。', 'Orca 说终端已创建，但没有给出编号。请检查 Orca，或按“我已在 Orca 关闭”。', '无法保存通道记录，所以什么都没有打开。请再试一次。', 'Duet 通道：开启检查期间收到关闭，已取消开启，没有建立终端。']],
  ['zh-Hant', ['沒有老闆 Bot。請固定一位大副，或在船長室設定填 Duet 老闆 Bot。', '船長室設定裡的老闆 Bot 名稱不合格。請用 1 到 128 個可見字元，不能換行。', 'Duet 通道：已顯示它的終端機。', 'Duet 通道正在啟動。', 'Duet 通道已關閉。', '新終端機還沒確認，所以不會再開第二個。請到 Orca 檢查終端機，關掉不需要的 Duet 終端機。', '正在關閉，請稍等。', 'Orca 仍然列出這個終端機，所以還不能確認已關閉。請先按「關閉」。', '無法讀取 Orca 的終端機清單。沒有任何改變，請稍後再試。', 'Orca 拒絕建立終端機，什麼都沒有開啟。', 'Orca 說終端機已建立，但沒有給出編號。請檢查 Orca，或按「我已在 Orca 關閉」。', '無法儲存通道紀錄，所以什麼都沒有開啟。請再試一次。', 'Duet 通道：開啟檢查期間收到關閉，已取消開啟，沒有建立終端機。']],
  ['ko', ['보스 봇이 없습니다. 첫째 항해사를 고정하거나 선장실 설정에서 Duet 보스 봇을 지정하세요.', '선장실 설정의 보스 봇 이름이 올바르지 않습니다. 줄바꿈 없이 보이는 문자 1~128자를 사용하세요.', 'Duet 채널: 터미널을 표시했습니다.', 'Duet 채널을 시작하는 중입니다.', 'Duet 채널을 닫았습니다.', '새 터미널이 아직 확인되지 않아 두 번째 터미널은 열지 않습니다. Orca에서 터미널을 확인하고 필요 없는 Duet 터미널을 닫으세요.', '닫는 중입니다. 잠시 기다려 주세요.', 'Orca 목록에 이 터미널이 아직 있어 닫혔다고 확인할 수 없습니다. 먼저 닫기를 누르세요.', 'Orca의 터미널 목록을 읽을 수 없습니다. 아무것도 바뀌지 않았습니다. 나중에 다시 시도하세요.', 'Orca가 터미널 생성을 거부했습니다. 아무것도 열리지 않았습니다.', 'Orca는 터미널이 만들어졌다고 했지만 ID를 주지 않았습니다. Orca를 확인하거나 ‘Orca에서 닫았습니다’를 누르세요.', '채널 기록을 저장할 수 없어 아무것도 열리지 않았습니다. 다시 시도하세요.', 'Duet 채널: 확인하는 동안 닫기 요청이 와서 열기를 취소했습니다. 터미널을 만들지 않았습니다.']],
  ['ja', ['ボスボットがありません。ファーストメイトを固定するか、船長室の設定で Duet のボスボットを指定してください。', '船長室の設定のボスボット名が正しくありません。改行を含まない表示可能な文字 1〜128 文字を使ってください。', 'Duet チャネル：ターミナルを表示しました。', 'Duet チャネルを起動しています。', 'Duet チャネルを閉じました。', '新しいターミナルはまだ確認できていないため、2つ目は開きません。Orca でターミナルを確認し、不要な Duet のターミナルを閉じてください。', '閉じています。しばらくお待ちください。', 'Orca の一覧にまだこのターミナルが残っているため、閉じたことは確認できません。先に「閉じる」を押してください。', 'Orca のターミナル一覧を読み取れませんでした。何も変わっていません。後でもう一度お試しください。', 'Orca がターミナルの作成を拒否しました。何も開いていません。', 'Orca はターミナルが作成されたと応答しましたが、ID がありませんでした。Orca を確認するか「Orca で閉じました」を押してください。', 'チャネルの記録を保存できなかったため、何も開いていません。もう一度お試しください。', 'Duet チャンネル：確認中に閉じる操作があったため起動を取り消しました。ターミナルは作成していません。']],
  ['es', ['No hay bot jefe. Fija un primer oficial o indica el bot jefe de Duet en los ajustes de CaptainRoom.', 'El nombre del bot jefe en los ajustes de CaptainRoom no es válido. Usa de 1 a 128 caracteres visibles, sin saltos de línea.', 'Canal Duet: se muestra su terminal.', 'El canal Duet se está iniciando.', 'El canal Duet está cerrado.', 'El nuevo terminal aún no está confirmado, así que no se abre un segundo. Revise los terminales de Orca y cierre los de Duet que no necesite.', 'Cerrando, espere por favor.', 'Orca sigue mostrando este terminal, así que no está confirmado como cerrado. Pulse Cerrar primero.', 'No se pudo leer la lista de terminales de Orca. No cambió nada; inténtelo más tarde.', 'Orca rechazó crear el terminal. No se abrió nada.', 'Orca dijo que el terminal se creó, pero no dio un id. Revise Orca o pulse «Ya lo cerré en Orca».', 'No se pudo guardar el registro del canal, así que no se abrió nada. Inténtelo de nuevo.', 'Canal Duet: un cierre durante las comprobaciones canceló la apertura. No se creó ningún terminal.']],
  ['fr', ['Aucun bot patron. Épinglez un premier officier ou indiquez le bot patron Duet dans les réglages de CaptainRoom.', 'Le nom du bot patron dans les réglages de CaptainRoom n’est pas valide. Utilisez de 1 à 128 caractères visibles, sans saut de ligne.', 'Canal Duet : son terminal est affiché.', 'Le canal Duet démarre.', 'Le canal Duet est fermé.', 'Le nouveau terminal n’est pas encore confirmé, donc aucun second n’est ouvert. Vérifiez les terminaux d’Orca et fermez ceux de Duet dont vous n’avez pas besoin.', 'Fermeture en cours, veuillez patienter.', 'Orca liste encore ce terminal, il n’est donc pas confirmé comme fermé. Appuyez d’abord sur Fermer.', 'Impossible de lire la liste des terminaux d’Orca. Rien n’a changé ; réessayez plus tard.', 'Orca a refusé de créer le terminal. Rien n’a été ouvert.', 'Orca indique que le terminal a été créé, mais sans identifiant. Vérifiez Orca ou appuyez sur «Fermé dans Orca».', 'Impossible d’enregistrer le journal du canal : rien n’a été ouvert. Réessayez.', 'Canal Duet : une fermeture pendant les vérifications a annulé l’ouverture. Aucun terminal n’a été créé.']],
  ['pt', ['Nenhum bot chefe. Fixe um primeiro imediato ou defina o bot chefe do Duet nas configurações do CaptainRoom.', 'O nome do bot chefe nas configurações do CaptainRoom não é válido. Use de 1 a 128 caracteres visíveis, sem quebras de linha.', 'Canal Duet: terminal exibido.', 'O canal Duet está iniciando.', 'Canal Duet fechado.', 'O novo terminal ainda não foi confirmado, então nenhum segundo é aberto. Verifique os terminais do Orca e feche os do Duet que não precisar.', 'Fechando, aguarde.', 'O Orca ainda lista este terminal, então ele não está confirmado como fechado. Pressione Fechar primeiro.', 'Não foi possível ler a lista de terminais do Orca. Nada mudou; tente novamente mais tarde.', 'O Orca recusou criar o terminal. Nada foi aberto.', 'O Orca disse que o terminal foi criado, mas não informou um id. Verifique o Orca ou pressione «Já fechei no Orca».', 'Não foi possível salvar o registro do canal, então nada foi aberto. Tente novamente.', 'Canal Duet: um fechamento durante as verificações cancelou a abertura. Nenhum terminal foi criado.']],
  ['ru', ['Нет босс-бота. Закрепите первого помощника или укажите босс-бота Duet в настройках CaptainRoom.', 'Имя босс-бота в настройках CaptainRoom некорректно. Используйте от 1 до 128 видимых символов, без переводов строк.', 'Канал Duet: показан его терминал.', 'Канал Duet запускается.', 'Канал Duet закрыт.', 'Новый терминал ещё не подтверждён, поэтому второй не открывается. Проверьте терминалы Orca и закройте ненужные терминалы Duet.', 'Закрываем, подождите.', 'Orca всё ещё показывает этот терминал, поэтому закрытие не подтверждено. Сначала нажмите «Закрыть».', 'Не удалось прочитать список терминалов Orca. Ничего не изменилось; повторите позже.', 'Orca отказалась создать терминал. Ничего не открылось.', 'Orca сообщила, что терминал создан, но не дала идентификатор. Проверьте Orca или нажмите «Закрыто в Orca».', 'Не удалось сохранить запись канала, поэтому ничего не открылось. Попробуйте ещё раз.', 'Канал Duet: закрытие во время проверок отменило открытие. Терминал не создан.']],
  ['tr', ['Patron bot yok. Bir birinci yardımcıyı sabitleyin veya CaptainRoom ayarlarında Duet patron botunu belirtin.', 'Eklenti ayarlarındaki patron bot adı geçersiz. Satır sonu olmadan 1 ila 128 görünür karakter kullanın.', 'Duet kanalı: terminali gösterildi.', 'Duet kanalı başlatılıyor.', 'Duet kanalı kapatıldı.', 'Yeni terminal henüz doğrulanmadı, bu yüzden ikincisi açılmıyor. Orca terminallerini kontrol edin ve ihtiyacınız olmayan Duet terminallerini kapatın.', 'Kapatılıyor, lütfen bekleyin.', 'Orca bu terminali hâlâ listeliyor, bu yüzden kapandığı doğrulanamadı. Önce Kapat’a basın.', 'Orca’nın terminal listesi okunamadı. Hiçbir şey değişmedi; daha sonra tekrar deneyin.', 'Orca terminali oluşturmayı reddetti. Hiçbir şey açılmadı.', 'Orca terminalin oluşturulduğunu söyledi ama bir kimlik vermedi. Orca’yı kontrol edin veya “Orca’da kapattım” düğmesine basın.', 'Kanal kaydı kaydedilemedi, bu yüzden hiçbir şey açılmadı. Tekrar deneyin.', 'Duet kanalı: kontroller sırasında kapatma geldi, açma iptal edildi. Terminal oluşturulmadı.']],
  ['de', ['Kein Chef-Bot. Heften Sie einen ersten Maat an oder legen Sie den Duet-Chef-Bot in den CaptainRoom-Einstellungen fest.', 'Der Chef-Bot-Name in den CaptainRoom-Einstellungen ist ungültig. Verwenden Sie 1 bis 128 sichtbare Zeichen ohne Zeilenumbruch.', 'Duet-Kanal: Terminal wird angezeigt.', 'Duet-Kanal startet.', 'Duet-Kanal ist geschlossen.', 'Das neue Terminal ist noch nicht bestätigt, deshalb wird kein zweites geöffnet. Prüfen Sie die Terminals in Orca und schließen Sie nicht benötigte Duet-Terminals.', 'Wird geschlossen, bitte warten.', 'Orca listet dieses Terminal noch, daher ist das Schließen nicht bestätigt. Drücken Sie zuerst Schließen.', 'Die Terminalliste von Orca konnte nicht gelesen werden. Nichts wurde geändert; versuchen Sie es später erneut.', 'Orca hat das Erstellen des Terminals abgelehnt. Nichts wurde geöffnet.', 'Orca meldet, dass das Terminal erstellt wurde, nennt aber keine ID. Prüfen Sie Orca oder drücken Sie „In Orca geschlossen“.', 'Der Kanalsatz konnte nicht gespeichert werden, daher wurde nichts geöffnet. Versuchen Sie es erneut.', 'Duet-Kanal: Ein Schließen während der Prüfungen hat das Öffnen abgebrochen. Es wurde kein Terminal erstellt.']]
])

const channelMessages: Record<string,string[]> = {
  ambiguousBoss: ["Another bot's name matches the boss bot's when case, spaces and character width are ignored, so questions cannot be delivered. Rename one of them in Orca.", "另一个 Bot 与老板 Bot 同名（大小写、空格和全角半角不计），问题无法送达。请到 Orca 给其中一个改名。", "另一個 Bot 和老闆 Bot 同名（不分大小寫、空白和全半形），問題無法送達。請到 Orca 替其中一個改名。", "대소문자, 공백, 전각·반각을 무시하면 보스 봇과 이름이 같은 봇이 있어 질문을 보낼 수 없습니다. Orca에서 하나의 이름을 바꾸세요.", "大文字と小文字、空白、全角と半角を区別しないと、ボス Bot と同じ名前の Bot があるため質問を送れません。Orca でどちらかの名前を変えてください。", "Otro bot tiene el mismo nombre que el bot jefe, sin contar mayúsculas, espacios ni ancho de caracteres, y las preguntas no pueden enviarse. Cambia uno de los nombres en Orca.", "Un autre bot porte le même nom que le bot responsable, sans tenir compte de la casse, des espaces ni de la largeur des caractères. Les questions ne peuvent pas être envoyées. Renommez-en un dans Orca.", "Outro bot tem o mesmo nome do bot chefe, sem contar maiúsculas, espaços e largura dos caracteres, e as perguntas não podem ser enviadas. Renomeie um deles no Orca.", "Имя другого бота совпадает с именем главного бота без учёта регистра, пробелов и ширины символов, поэтому вопросы не доставляются. Переименуйте одного из них в Orca.", "Büyük/küçük harf, boşluk ve karakter genişliği dışında yönetici botla aynı ada sahip başka bir bot var, bu yüzden sorular gönderilemiyor. Orca’da birinin adını değiştirin.", "Ein anderer Bot heißt wie der Chef-Bot, wenn man Groß-/Kleinschreibung, Leerzeichen und Zeichenbreite ignoriert. Fragen können nicht zugestellt werden. Benennen Sie einen davon in Orca um."],
  sessionTooLong: ["The launch command is too long. Shorten the Duet name in CaptainRoom settings.", "启动命令过长，请在船长室设置中缩短 Duet 名称。", "啟動指令過長，請到船長室設定縮短 Duet 名稱。", "실행 명령이 너무 깁니다. 선장실 설정에서 Duet 이름을 줄이세요.", "起動コマンドが長すぎます。船長室の設定で Duet の名前を短くしてください。", "El comando es demasiado largo. Acorta el nombre de Duet en los ajustes de CaptainRoom.", "Commande trop longue. Raccourcissez le nom Duet dans les paramètres de CaptainRoom.", "Comando longo demais. Encurte o nome do Duet nas configurações do CaptainRoom.", "Команда слишком длинная. Сократите имя Duet в настройках CaptainRoom.", "Komut çok uzun. CaptainRoom ayarlarında Duet adını kısaltın.", "Startbefehl zu lang. Kürzen Sie den Duet-Namen in den CaptainRoom-Einstellungen."],
  setupUnavailable: ["Cannot verify the full workspace list. Check CaptainRoom settings.", "无法核实完整工作区列表，请检查船长室设置。", "無法確認完整的工作區清單，請檢查船長室設定。", "전체 작업 공간 목록을 확인할 수 없습니다. 선장실 설정을 확인하세요.", "一覧を確認できません。船長室の設定を確認してください。", "No se pudo verificar la lista completa. Revisa los ajustes de CaptainRoom.", "Liste complète indisponible. Vérifiez les paramètres de CaptainRoom.", "Lista completa indisponível. Confira as configurações do CaptainRoom.", "Полный список недоступен. Проверьте настройки CaptainRoom.", "Tam liste doğrulanamadı. CaptainRoom ayarlarını kontrol edin.", "Vollständige Liste nicht verfügbar. CaptainRoom-Einstellungen prüfen."],
  damaged: ["Duet records are damaged. Check Orca before confirming.", "Duet 记录损坏，请到 Orca 检查后再确认。", "Duet 紀錄損壞，請到 Orca 檢查後再確認。", "Duet 기록이 손상되었습니다. Orca에서 확인하세요.", "Duet の記録が破損しています。Orca を確認してください。", "Registro de Duet dañado. Revisa Orca antes de confirmar.", "Données Duet endommagées. Vérifiez Orca avant de confirmer.", "Registro do Duet danificado. Verifique o Orca antes de confirmar.", "Запись Duet повреждена. Проверьте Orca перед подтверждением.", "Duet kaydı bozuk. Onaylamadan önce Orca’yı kontrol edin.", "Duet-Eintrag beschädigt. Vor Bestätigung Orca prüfen."],
  previousClosed: ["The previous terminal is closed. Press again to open.", "上一个终端已关闭，请再按一次。", "上一個終端機已關閉，請再按一次。", "이전 터미널이 닫혔습니다. 다시 누르세요.", "前の端末は閉じました。もう一度押してください。", "Terminal anterior cerrado. Pulsa de nuevo.", "Terminal précédent fermé. Appuyez à nouveau.", "Terminal anterior fechado. Pressione novamente.", "Предыдущий терминал закрыт. Нажмите ещё раз.", "Önceki terminal kapandı. Tekrar basın.", "Vorheriges Terminal geschlossen. Erneut drücken."],
  focusFailed: ["Duet is open, but Orca could not switch to its terminal.", "Duet 已打开，但无法切换到终端。", "Duet 通道已開啟，但無法切換到終端機。", "Duet이 열려 있지만 터미널로 전환할 수 없습니다.", "Duet は開いていますが端末に切り替えられません。", "Duet está abierto, pero no se pudo mostrar el terminal.", "Duet est ouvert, mais le terminal ne peut pas être affiché.", "Duet está aberto, mas não foi possível mostrar o terminal.", "Duet открыт, но перейти в терминал не удалось.", "Duet açık ancak terminale geçilemedi.", "Duet ist offen, aber der Wechsel zum Terminal ist fehlgeschlagen."],

  retry: ["Wait for this operation to finish, then press again.", "请等本次操作结束后再按一次。", "請等這次完成後再按一次。", "작업이 끝나면 다시 누르세요.", "処理終了後にもう一度押してください。", "Espera a que termine y vuelve a pulsar.", "Attendez la fin puis appuyez à nouveau.", "Aguarde o fim e pressione novamente.", "Дождитесь завершения и нажмите ещё раз.", "İşlem bitince tekrar basın.", "Bitte nach Abschluss erneut drücken."],
  tracked: ["Duet terminal tracked. Check Orca before confirming.", "正在跟踪 Duet 终端，请先检查 Orca。", "仍有 Duet 終端機紀錄，請先查看 Orca。", "Duet 터미널 기록이 있습니다. Orca를 확인하세요.", "Duet の記録があります。Orca を確認してください。", "Hay un registro de Duet. Revisa Orca.", "Terminal Duet enregistré. Vérifiez Orca.", "Há um registro do Duet. Verifique o Orca.", "Есть запись Duet. Проверьте Orca.", "Duet kaydı var. Orca’yı kontrol edin.", "Duet-Eintrag vorhanden. Orca prüfen."],
  kept: ["Awaiting verification. Permission folder retained.", "仍待核实，已保留权限文件夹。", "仍待確認，已保留權限資料夾。", "확인 대기 중입니다. 권한 폴더를 유지합니다.", "確認待ちのため権限フォルダーを保持します。", "Pendiente de verificación. Se conserva la carpeta de permisos.", "En attente de vérification. Dossier des autorisations conservé.", "Aguardando verificação. Pasta de permissões mantida.", "Ожидается проверка. Папка разрешений сохранена.", "Doğrulama bekleniyor. İzin klasörü korundu.", "Prüfung ausstehend. Berechtigungsordner bleibt erhalten."],
  keptUnreadable: ["List unavailable. Permission folder retained.", "无法读取列表，已保留权限文件夹。", "清單讀不到，已保留權限資料夾。", "목록을 읽을 수 없어 권한 폴더를 유지합니다.", "一覧を取得できず権限フォルダーを保持します。", "Lista no disponible. Se conserva la carpeta de permisos.", "Liste indisponible. Dossier des autorisations conservé.", "Lista indisponível. Pasta de permissões mantida.", "Список недоступен. Папка разрешений сохранена.", "Liste okunamadı. İzin klasörü korundu.", "Liste nicht verfügbar. Berechtigungsordner bleibt erhalten."],
  saveWarning: ["Save failed. The terminal may be running.", "保存失败，终端可能仍在运行。", "存檔失敗，終端機可能仍在執行。", "저장 실패. 터미널이 실행 중일 수 있습니다.", "保存失敗。端末が動作中の可能性があります。", "Error al guardar. El terminal puede seguir activo.", "Échec de sauvegarde. Le terminal peut être actif.", "Falha ao salvar. O terminal pode estar ativo.", "Ошибка сохранения. Терминал может работать.", "Kayıt başarısız. Terminal çalışıyor olabilir.", "Speichern fehlgeschlagen. Terminal läuft möglicherweise."],
  confirmDelete: ["I closed it in Orca", "我已在 Orca 关闭", "我已在 Orca 關閉", "Orca에서 닫았습니다", "Orca で閉じました", "Ya lo cerré en Orca", "Fermé dans Orca", "Já fechei no Orca", "Закрыто в Orca", "Orca’da kapattım", "In Orca geschlossen"],
  confirmDeleteNote: ["Confirm only after closing all Duet terminals. This can delete permission folders.", "仅在关闭所有 Duet 终端后确认，可能删除权限文件夹。", "關閉所有 Duet 終端機後才確認，可能會刪除權限資料夾。", "모든 Duet 터미널을 닫은 후 확인하세요. 권한 폴더가 삭제될 수 있습니다.", "Duet 端末をすべて閉じてから確認してください。権限フォルダーが削除される場合があります。", "Confirma solo tras cerrar todos los terminales Duet. Puede borrar carpetas de permisos.", "Confirmez après fermeture de tous les terminaux Duet. Les dossiers des autorisations peuvent être supprimés.", "Confirme após fechar todos os terminais Duet. Pode excluir pastas de permissões.", "Подтвердите после закрытия всех терминалов Duet. Папки разрешений могут быть удалены.", "Tüm Duet terminallerini kapattıktan sonra onaylayın. İzin klasörleri silinebilir.", "Erst nach Schließen aller Duet-Terminals bestätigen. Berechtigungsordner können gelöscht werden."],
  loadFailed: ["Cannot verify saved Duet records. Try again.", "无法核实 Duet 记录，请重试。", "無法確認 Duet 紀錄，請再試一次。", "Duet 기록을 확인할 수 없습니다. 다시 시도하세요.", "Duet 記録を確認できません。再試行してください。", "No se pueden verificar los registros de Duet. Reintenta.", "Vérification des données Duet impossible. Réessayez.", "Não foi possível verificar os registros Duet. Tente novamente.", "Не удалось проверить записи Duet. Повторите попытку.", "Duet kayıtları doğrulanamadı. Tekrar deneyin.", "Duet-Einträge nicht überprüfbar. Bitte erneut versuchen."],
  pendingCreate: ["Waiting for Orca to answer. Check Duet terminals in Orca.", "等待 Orca 回复，请检查 Duet 终端。", "正在等 Orca 回覆，請查看 Duet 終端機。", "Orca 응답 대기 중입니다. Duet 터미널을 확인하세요.", "Orca の応答待ちです。Duet 端末を確認してください。", "Esperando a Orca. Revisa los terminales Duet.", "En attente de réponse. Vérifiez les terminaux Duet.", "Aguardando o Orca. Verifique os terminais Duet.", "Ожидание ответа Orca. Проверьте терминалы Duet.", "Orca yanıtı bekleniyor. Duet terminallerini kontrol edin.", "Warten auf Orca. Duet-Terminals prüfen."],
  closeFailed: ["Could not confirm closure. The terminal may still be running.", "无法确认关闭，终端可能仍在运行。", "無法確認已關閉，終端機可能還在執行。", "종료를 확인할 수 없습니다. 터미널이 실행 중일 수 있습니다.", "終了を確認できません。端末が動作中の可能性があります。", "Cierre sin confirmar. El terminal puede seguir activo.", "Fermeture non confirmée. Le terminal peut être actif.", "Fechamento não confirmado. O terminal pode estar ativo.", "Закрытие не подтверждено. Терминал может работать.", "Kapanış doğrulanamadı. Terminal çalışıyor olabilir.", "Schließen nicht bestätigt. Terminal läuft möglicherweise."]
}
const channelLanguages = ["en", "zh", "zh-Hant", "ko", "ja", "es", "fr", "pt", "ru", "tr", "de"]
export function duetText(locale: string, code: string) {
  if(Object.hasOwn(channelMessages,code)) return channelMessages[code][Math.max(0,channelLanguages.indexOf(locale))]
  const row = duetTexts.get(locale) ?? duetTexts.get('en')!
  const i = duetKeys.indexOf(code)
  if (i >= 0) return row[i]
  const notices = duetNotices.get(locale) ?? duetNotices.get('en')!
  const j = duetNoticeKeys.indexOf(code)
  return j < 0 ? row[9] : notices[j]
}
