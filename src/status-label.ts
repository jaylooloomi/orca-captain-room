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
  ['en', ['Duet channel', 'The terminal asks whether to trust this folder. Type y and press Enter.', 'The terminal asks whether to turn on Remote Control. Type y and press Enter (asked once).', 'The terminal asks for a spawn mode. Type 1 (same-dir) and press Enter.', 'The claude command was not found. Install Claude Code first.', 'This Claude Code cannot use remote-control --settings. Update to v2.1.332 or later.', 'Set the Duet workspace in the plugin settings. It is required, and its name must match a workspace exactly.', 'No workspace has the name set for Duet.', 'Several workspaces have the name set for Duet. Rename one.', 'The Duet channel could not start.']],
  ['zh', ['Duet 通道', '终端在问是否信任这个文件夹，请输入 y 并按 Enter。', '终端在问是否开启 Remote Control，请输入 y 并按 Enter（只问一次）。', '终端在问 spawn mode，请输入 1（same-dir）并按 Enter。', '找不到 claude 命令，请先安装 Claude Code。', '这版 Claude Code 不支持 remote-control --settings，请更新到 v2.1.332 以上。', '请在插件设置填写 Duet 工作区。这是必填项，名称要和工作区完全一样。', '找不到设置的 Duet 工作区。', '有好几个工作区同名，请改名。', 'Duet 通道无法启动。']],
  ['zh-Hant', ['Duet 通道', '終端機在問要不要信任這個資料夾，請輸入 y 按 Enter。', '終端機在問要不要開啟 Remote Control，請輸入 y 按 Enter（只問一次）。', '終端機在問 spawn mode，請輸入 1（same-dir）按 Enter。', '找不到 claude 指令，請先安裝 Claude Code。', '這版 Claude Code 不支援 remote-control --settings，請更新到 v2.1.332 以上。', '請在外掛設定填 Duet 工作區。這是必填，名稱要和工作區完全一樣。', '找不到設定的 Duet 工作區。', '有好幾個工作區同名，請改名。', 'Duet 通道無法啟動。']],
  ['ko', ['Duet 채널', '터미널이 이 폴더를 신뢰할지 묻습니다. y를 입력하고 Enter를 누르세요.', '터미널이 Remote Control을 켤지 묻습니다. y를 입력하고 Enter를 누르세요(한 번만).', '터미널이 spawn mode를 묻습니다. 1(same-dir)을 입력하고 Enter를 누르세요.', 'claude 명령을 찾을 수 없습니다. 먼저 Claude Code를 설치하세요.', '이 Claude Code는 remote-control --settings를 지원하지 않습니다. v2.1.332 이상으로 업데이트하세요.', 'Duet 작업 공간을 플러그인 설정에 입력하세요. 필수이며 작업 공간 이름과 정확히 같아야 합니다.', 'Duet 작업 공간을 찾을 수 없습니다.', '같은 이름의 작업 공간이 여러 개입니다. 이름을 바꾸세요.', 'Duet 채널을 시작할 수 없습니다.']],
  ['ja', ['Duet チャネル', 'ターミナルがこのフォルダーを信頼するか尋ねています。y を入力して Enter を押してください。', 'ターミナルが Remote Control を有効にするか尋ねています。y を入力して Enter を押してください（初回のみ）。', 'ターミナルが spawn mode を尋ねています。1（same-dir）を入力して Enter を押してください。', 'claude コマンドが見つかりません。先に Claude Code をインストールしてください。', 'この Claude Code は remote-control --settings に対応していません。v2.1.332 以降に更新してください。', 'プラグイン設定で Duet のワークスペースを入力してください。必須で、ワークスペース名と完全に一致させる必要があります。', '指定した Duet のワークスペースが見つかりません。', '同じ名前のワークスペースが複数あります。名前を変えてください。', 'Duet チャネルを開始できません。']],
  ['es', ['Canal Duet', 'La terminal pregunta si confiar en esta carpeta. Escribe y y pulsa Intro.', 'La terminal pregunta si activar Remote Control. Escribe y y pulsa Intro (solo una vez).', 'La terminal pide un spawn mode. Escribe 1 (same-dir) y pulsa Intro.', 'No se encontró el comando claude. Instala Claude Code primero.', 'Este Claude Code no admite remote-control --settings. Actualiza a v2.1.332 o posterior.', 'Indica el espacio de Duet en los ajustes del plugin. Es obligatorio y el nombre debe coincidir exactamente.', 'No existe el espacio elegido para Duet.', 'Varios espacios tienen ese nombre. Cambia uno.', 'No se pudo iniciar el canal Duet.']],
  ['fr', ['Canal Duet', 'Le terminal demande s’il faut faire confiance à ce dossier. Tapez y puis Entrée.', 'Le terminal demande s’il faut activer Remote Control. Tapez y puis Entrée (une seule fois).', 'Le terminal demande un spawn mode. Tapez 1 (same-dir) puis Entrée.', 'Commande claude introuvable. Installez d’abord Claude Code.', 'Ce Claude Code ne prend pas en charge remote-control --settings. Passez à la v2.1.332 ou plus.', 'Indiquez l’espace Duet dans les réglages du plugin. Il est obligatoire et le nom doit correspondre exactement.', 'L’espace choisi pour Duet est introuvable.', 'Plusieurs espaces portent ce nom. Renommez-en un.', 'Impossible de démarrer le canal Duet.']],
  ['pt', ['Canal Duet', 'O terminal pergunta se deve confiar nesta pasta. Digite y e pressione Enter.', 'O terminal pergunta se deve ativar o Remote Control. Digite y e pressione Enter (só uma vez).', 'O terminal pede um spawn mode. Digite 1 (same-dir) e pressione Enter.', 'Comando claude não encontrado. Instale o Claude Code primeiro.', 'Este Claude Code não aceita remote-control --settings. Atualize para v2.1.332 ou mais.', 'Informe o espaço do Duet nas configurações do plugin. É obrigatório e o nome deve ser exatamente igual.', 'O espaço escolhido para o Duet não existe.', 'Vários espaços têm esse nome. Renomeie um.', 'Não foi possível iniciar o canal Duet.']],
  ['ru', ['Канал Duet', 'Терминал спрашивает, доверять ли этой папке. Введите y и нажмите Enter.', 'Терминал спрашивает, включить ли Remote Control. Введите y и нажмите Enter (один раз).', 'Терминал спрашивает spawn mode. Введите 1 (same-dir) и нажмите Enter.', 'Команда claude не найдена. Сначала установите Claude Code.', 'Эта версия Claude Code не поддерживает remote-control --settings. Обновите до v2.1.332 или новее.', 'Укажите рабочее пространство Duet в настройках плагина. Оно обязательно, имя должно совпадать точно.', 'Пространство для Duet не найдено.', 'Несколько пространств с таким именем. Переименуйте одно.', 'Не удалось запустить канал Duet.']],
  ['tr', ['Duet kanalı', 'Terminal bu klasöre güvenilip güvenilmeyeceğini soruyor. y yazıp Enter’a basın.', 'Terminal Remote Control’ün açılıp açılmayacağını soruyor. y yazıp Enter’a basın (bir kez).', 'Terminal bir spawn mode soruyor. 1 (same-dir) yazıp Enter’a basın.', 'claude komutu bulunamadı. Önce Claude Code’u kurun.', 'Bu Claude Code remote-control --settings desteklemiyor. v2.1.332 veya üstüne güncelleyin.', 'Eklenti ayarlarında Duet çalışma alanını girin. Zorunludur ve adı birebir aynı olmalıdır.', 'Duet için seçilen çalışma alanı bulunamadı.', 'Bu adda birden çok çalışma alanı var. Birini yeniden adlandırın.', 'Duet kanalı başlatılamadı.']],
  ['de', ['Duet-Kanal', 'Das Terminal fragt, ob es diesem Ordner vertrauen soll. y eingeben und Enter drücken.', 'Das Terminal fragt, ob Remote Control eingeschaltet werden soll. y eingeben und Enter drücken (nur einmal).', 'Das Terminal fragt nach einem spawn mode. 1 (same-dir) eingeben und Enter drücken.', 'Befehl claude nicht gefunden. Zuerst Claude Code installieren.', 'Dieses Claude Code unterstützt remote-control --settings nicht. Auf v2.1.332 oder neuer aktualisieren.', 'Tragen Sie den Duet-Arbeitsbereich in den Plugin-Einstellungen ein. Pflicht; der Name muss genau stimmen.', 'Der für Duet gewählte Arbeitsbereich fehlt.', 'Mehrere Arbeitsbereiche heißen so. Einen umbenennen.', 'Der Duet-Kanal konnte nicht starten.']]
])

// Duet channel: messages the command palette and the panel show after an open or close.
// Order: noBoss, badBoss, shown, starting, closed, closeFailed
const duetNoticeKeys = ['noBoss', 'badBoss', 'shown', 'starting', 'closed', 'closeFailed', 'createUnknown']
const duetNotices = new Map<string, string[]>([
  ['en', ['No boss bot is set. Pin a first mate, or set the Duet boss bot in the plugin settings.', 'The boss bot name in the plugin settings is not valid. Use 1 to 128 visible characters, with no line breaks.', 'Duet channel: showing its terminal.', 'Duet channel is starting.', 'Duet channel is closed.', 'The Duet channel could not be closed. It is still running.', 'The new terminal may have opened but could not be confirmed. Check the terminals in Orca and close any Duet terminal you do not need. Nothing was deleted.']],
  ['zh', ['没有老板 Bot。请固定一位大副，或在插件设置填写 Duet 老板 Bot。', '插件设置里的老板 Bot 名称不合格。请用 1 到 128 个可见字符，不能换行。', 'Duet 通道：已显示它的终端。', 'Duet 通道正在启动。', 'Duet 通道已关闭。', 'Duet 通道无法关闭，它仍在运行。', '新终端机可能已开启，但无法确认。请到 Orca 检查，关闭不需要的 Duet 终端机。没有删除任何东西。']],
  ['zh-Hant', ['沒有老闆 Bot。請固定一位大副，或在外掛設定填 Duet 老闆 Bot。', '外掛設定裡的老闆 Bot 名稱不合格。請用 1 到 128 個可見字元，不能換行。', 'Duet 通道：已顯示它的終端機。', 'Duet 通道正在啟動。', 'Duet 通道已關閉。', 'Duet 通道無法關閉，它仍在執行。', '新終端機可能已開啟，但無法確認。請到 Orca 檢查，關閉不需要的 Duet 終端機。沒有刪除任何東西。']],
  ['ko', ['보스 봇이 없습니다. 첫째 항해사를 고정하거나 플러그인 설정에서 Duet 보스 봇을 지정하세요.', '플러그인 설정의 보스 봇 이름이 올바르지 않습니다. 줄바꿈 없이 보이는 문자 1~128자를 사용하세요.', 'Duet 채널: 터미널을 표시했습니다.', 'Duet 채널을 시작하는 중입니다.', 'Duet 채널을 닫았습니다.', 'Duet 채널을 닫을 수 없습니다. 아직 실행 중입니다.', '새 터미널이 열렸을 수 있지만 확인하지 못했습니다. Orca에서 터미널을 확인하고 필요 없는 Duet 터미널을 닫으세요. 아무것도 삭제하지 않았습니다.']],
  ['ja', ['ボスボットがありません。ファーストメイトを固定するか、プラグイン設定で Duet のボスボットを指定してください。', 'プラグイン設定のボスボット名が正しくありません。改行を含まない表示可能な文字 1〜128 文字を使ってください。', 'Duet チャネル：ターミナルを表示しました。', 'Duet チャネルを起動しています。', 'Duet チャネルを閉じました。', 'Duet チャネルを閉じられませんでした。まだ動作しています。', '新しいターミナルが開いた可能性がありますが、確認できませんでした。Orca でターミナルを確認し、不要な Duet のターミナルを閉じてください。何も削除していません。']],
  ['es', ['No hay bot jefe. Fija un primer oficial o indica el bot jefe de Duet en los ajustes del plugin.', 'El nombre del bot jefe en los ajustes del plugin no es válido. Usa de 1 a 128 caracteres visibles, sin saltos de línea.', 'Canal Duet: se muestra su terminal.', 'El canal Duet se está iniciando.', 'El canal Duet está cerrado.', 'No se pudo cerrar el canal Duet; sigue en marcha.', 'Es posible que el nuevo terminal se haya abierto, pero no se pudo confirmar. Revise los terminales de Orca y cierre los de Duet que no necesite. No se eliminó nada.']],
  ['fr', ['Aucun bot patron. Épinglez un premier officier ou indiquez le bot patron Duet dans les réglages du plugin.', 'Le nom du bot patron dans les réglages du plugin n’est pas valide. Utilisez de 1 à 128 caractères visibles, sans saut de ligne.', 'Canal Duet : son terminal est affiché.', 'Le canal Duet démarre.', 'Le canal Duet est fermé.', 'Le canal Duet n’a pas pu être fermé ; il tourne toujours.', 'Le nouveau terminal a peut-être été ouvert, mais on n’a pas pu le confirmer. Vérifiez les terminaux d’Orca et fermez ceux de Duet dont vous n’avez pas besoin. Rien n’a été supprimé.']],
  ['pt', ['Nenhum bot chefe. Fixe um primeiro imediato ou defina o bot chefe do Duet nas configurações do plugin.', 'O nome do bot chefe nas configurações do plugin não é válido. Use de 1 a 128 caracteres visíveis, sem quebras de linha.', 'Canal Duet: terminal exibido.', 'O canal Duet está iniciando.', 'Canal Duet fechado.', 'Não foi possível fechar o canal Duet; ele continua em execução.', 'O novo terminal pode ter sido aberto, mas não foi possível confirmar. Verifique os terminais do Orca e feche os do Duet que não precisar. Nada foi excluído.']],
  ['ru', ['Нет босс-бота. Закрепите первого помощника или укажите босс-бота Duet в настройках плагина.', 'Имя босс-бота в настройках плагина некорректно. Используйте от 1 до 128 видимых символов, без переводов строк.', 'Канал Duet: показан его терминал.', 'Канал Duet запускается.', 'Канал Duet закрыт.', 'Не удалось закрыть канал Duet, он всё ещё работает.', 'Новый терминал мог открыться, но подтвердить это не удалось. Проверьте терминалы Orca и закройте ненужные терминалы Duet. Ничего не удалено.']],
  ['tr', ['Patron bot yok. Bir birinci yardımcıyı sabitleyin veya eklenti ayarlarında Duet patron botunu belirtin.', 'Eklenti ayarlarındaki patron bot adı geçersiz. Satır sonu olmadan 1 ila 128 görünür karakter kullanın.', 'Duet kanalı: terminali gösterildi.', 'Duet kanalı başlatılıyor.', 'Duet kanalı kapatıldı.', 'Duet kanalı kapatılamadı; hâlâ çalışıyor.', 'Yeni terminal açılmış olabilir ama doğrulanamadı. Orca terminallerini kontrol edin ve ihtiyacınız olmayan Duet terminallerini kapatın. Hiçbir şey silinmedi.']],
  ['de', ['Kein Chef-Bot. Heften Sie einen ersten Maat an oder legen Sie den Duet-Chef-Bot in den Plugin-Einstellungen fest.', 'Der Chef-Bot-Name in den Plugin-Einstellungen ist ungültig. Verwenden Sie 1 bis 128 sichtbare Zeichen ohne Zeilenumbruch.', 'Duet-Kanal: Terminal wird angezeigt.', 'Duet-Kanal startet.', 'Duet-Kanal ist geschlossen.', 'Duet-Kanal konnte nicht geschlossen werden; er läuft noch.', 'Das neue Terminal wurde möglicherweise geöffnet, konnte aber nicht bestätigt werden. Prüfen Sie die Terminals in Orca und schließen Sie nicht benötigte Duet-Terminals. Es wurde nichts gelöscht.']]
])

export function duetText(locale: string, code: string) {
  const row = duetTexts.get(locale) ?? duetTexts.get('en')!
  const i = duetKeys.indexOf(code)
  if (i >= 0) return row[i]
  const notices = duetNotices.get(locale) ?? duetNotices.get('en')!
  const j = duetNoticeKeys.indexOf(code)
  return j < 0 ? row[9] : notices[j]
}
