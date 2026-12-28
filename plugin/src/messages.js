const languages = ['en','zh','zh-Hant','ko','ja','es','fr','pt','ru','tr','de']
function language(tag) {
  const code = String(tag).toLowerCase().replaceAll('_','-')
  if (/^zh-(tw|hk|mo|hant)($|-)/.test(code)) return 'zh-Hant'
  const base = code.split('-')[0]
  return languages.includes(base) ? base : 'en'
}
const messages = {
  untitled: ["Untitled", "无标题", "無標題", "제목 없음", "無題", "Sin título", "Sans titre", "Sem título", "Без названия", "Başlıksız", "Ohne Titel"],
  noContent: ["No content", "无内容", "無內容", "내용 없음", "内容なし", "Sin contenido", "Sans contenu", "Sem conteúdo", "Нет содержимого", "İçerik yok", "Kein Inhalt"],
  unnamed: ["Unnamed department", "未命名部门", "未命名部門", "이름 없는 부서", "名称未設定の部署", "Departamento sin nombre", "Département sans nom", "Departamento sem nome", "Отдел без названия", "Adsız departman", "Unbenannte Abteilung"],
  visible: ["Shown", "已显示", "顯示中", "표시됨", "表示中", "Visible", "Visible", "Visível", "Показано", "Görünür", "Eingeblendet"],
  hidden: ["Hidden", "已隐藏", "已隱藏", "숨김", "非表示", "Oculto", "Masqué", "Oculto", "Скрыто", "Gizli", "Ausgeblendet"],
  groupsMissing: ["Group read failed. No department list available.", "读取分组失败，暂无部门列表", "群組資料讀取失敗，目前沒有可用的部門名單", "그룹 읽기 실패. 부서 목록이 없습니다", "グループの読み込みに失敗し、部署一覧がありません", "Error al leer grupos. No hay lista de departamentos", "Lecture des groupes impossible. Aucune liste de départements", "Falha ao ler grupos. Sem lista de departamentos", "Ошибка чтения групп. Список отделов недоступен", "Gruplar okunamadı. Departman listesi yok", "Gruppen nicht lesbar. Keine Abteilungsliste verfügbar"],
  groupsStale: ["Group read failed. Showing the last list.", "读取分组失败，显示上次的列表", "群組資料讀取失敗，顯示上次成功讀到的名單", "그룹 읽기 실패. 이전 목록 표시", "グループ読込失敗。前回の一覧を表示中", "No se leyeron los grupos. Se muestra la lista anterior", "Lecture des groupes impossible. Liste précédente affichée", "Falha ao ler grupos. Mostrando lista anterior", "Ошибка чтения групп. Показан прежний список", "Gruplar okunamadı. Önceki liste gösteriliyor", "Gruppen nicht lesbar. Letzte Liste angezeigt"],
  structureStale: ["Bot or workspace read failed. Showing previous data.", "读取 Bot 或工作区失败，显示上次的数据", "Bot 或工作區資料讀取失敗，顯示上次成功的內容", "봇 또는 작업 공간 읽기 실패. 이전 데이터 표시", "ボットまたはワークスペースの読込失敗。前回のデータを表示中", "Error al leer bots o espacios. Se muestran datos anteriores", "Échec de lecture des bots ou espaces. Données précédentes affichées", "Erro ao ler bots ou espaços. Dados anteriores exibidos", "Ошибка чтения ботов или рабочих областей. Показаны прежние данные", "Bot veya çalışma alanı okunamadı. Önceki veriler gösteriliyor", "Bots oder Arbeitsbereiche nicht lesbar. Letzte Daten angezeigt"],
  agentsStale: ["Worker read failed. Showing the previous list.", "读取 worker 列表失败，显示上次的数据", "worker 清單讀取失敗，顯示上次成功的內容", "작업자 읽기 실패. 이전 목록 표시", "ワーカーの読込失敗。前回の一覧を表示中", "Error al leer agentes. Se muestra la lista anterior", "Lecture des agents impossible. Liste précédente affichée", "Falha ao ler agentes. Lista anterior exibida", "Ошибка чтения агентов. Показан предыдущий список", "Çalışanlar okunamadı. Önceki liste gösteriliyor", "Worker nicht lesbar. Letzte Liste angezeigt"],
  agentsUnknown: ["Workers unavailable. Reply count unknown.", "尚未读取 worker 列表，待回复数量未知", "worker 清單尚未讀到，「等你」數字不是實際值", "작업자 목록 없음. 답장 수 알 수 없음", "ワーカー一覧未取得。要返信件数不明", "Sin lista de agentes. Respuestas pendientes desconocidas", "Agents indisponibles. Nombre de réponses attendues inconnu", "Agentes indisponíveis. Total de respostas pendentes desconhecido", "Агенты недоступны. Число ожидающих ответа неизвестно", "Çalışan listesi yok. Bekleyen yanıt sayısı bilinmiyor", "Worker fehlen. Zahl ausstehender Antworten unbekannt"],
  itemsStale: ["Some bot inboxes could not be read. Showing previous data.", "部分 Bot 收件箱读取失败，显示上次的数据", "部分 Bot 的信箱項目讀取失敗，顯示上次成功的內容", "일부 봇 받은편지함 읽기 실패. 이전 데이터 표시", "一部の受信箱を取得できず、前回のデータを表示中", "Error al leer algunas bandejas. Se muestran datos anteriores", "Certaines boîtes sont illisibles. Données précédentes affichées", "Falha ao ler algumas caixas. Dados anteriores exibidos", "Часть почты недоступна. Показаны прежние данные", "Bazı kutular okunamadı. Önceki veriler gösteriliyor", "Einige Postfächer nicht lesbar. Letzte Daten angezeigt"],
  itemsUnknown: ["Inbox unavailable. Reply count unknown.", "尚未读取收件箱，待回复数量未知", "信箱項目尚未讀到，「等你」數字不是實際值", "받은편지함 없음. 답장 수 알 수 없음", "受信箱未取得。要返信件数不明", "Bandeja no disponible. Respuestas pendientes desconocidas", "Boîte indisponible. Nombre de réponses attendues inconnu", "Caixa indisponível. Total de respostas pendentes desconhecido", "Почта недоступна. Число ожидающих ответа неизвестно", "Gelen kutusu yok. Bekleyen yanıt sayısı bilinmiyor", "Postfach fehlt. Zahl ausstehender Antworten unbekannt"],
  page100: ["Some bots exceed 100 items. Only the first page is counted.", "部分 Bot 超过 100 条事项，仅显示首页，计数不完整", "部分 Bot 超過 100 筆，只顯示第一頁，信箱與數量不完整", "일부 봇이 100건을 초과해 첫 페이지만 집계합니다", "100件超のボットは最初のページだけを集計", "Más de 100 elementos por bot. Solo se cuenta la primera página", "Au-delà de 100 éléments par bot, seule la première page est comptée", "Acima de 100 itens por bot, só a primeira página é contada", "У некоторых ботов более 100 записей. Учтена только первая страница", "100 öğeyi aşan botlarda yalnızca ilk sayfa sayılır", "Bei über 100 Einträgen pro Bot zählt nur die erste Seite"],
  questionsStale: ["Pending and active items unavailable. CLI data may be stale.", "待回复和进行中的事项读取失败，命令行数据可能已过期", "待答與進行中項目讀取失敗，顯示命令列資料（可能已過期）", "대기 및 진행 항목 읽기 실패. CLI 정보가 오래되었을 수 있습니다", "要返信と進行中の項目を取得できません。CLI データは古い可能性があります", "Pendientes y activos no disponibles. Datos CLI posiblemente antiguos", "Éléments en attente et actifs indisponibles. Données CLI potentiellement obsolètes", "Itens pendentes e ativos indisponíveis. Dados da CLI podem estar desatualizados", "Ожидающие и активные записи недоступны. Данные CLI могут устареть", "Bekleyen ve etkin öğeler okunamadı. CLI verileri eski olabilir", "Offene und aktive Einträge fehlen. CLI-Daten eventuell veraltet"],
  groupsFormat: ["Invalid group format", "分组记录格式错误", "群組紀錄格式不符", "그룹 형식 오류", "グループ形式が不正", "Formato de grupo inválido", "Format de groupe incorrect", "Formato de grupo inválido", "Неверный формат группы", "Geçersiz grup biçimi", "Ungültiges Gruppenformat"],
  windowsOnly: ["Group reading requires Windows", "仅支持在 Windows 上读取分组", "目前只支援 Windows 上的群組讀取", "Windows에서만 그룹 읽기 가능", "グループ読込は Windows のみ", "Los grupos requieren Windows", "Lecture des groupes sous Windows uniquement", "Grupos disponíveis apenas no Windows", "Чтение групп доступно только в Windows", "Gruplar yalnızca Windows’ta okunabilir", "Gruppen nur unter Windows lesbar"],
  groupsNotFound: ["Orca group data not found", "找不到 Orca 分组数据", "找不到 Orca 的群組資料", "Orca 그룹 데이터 없음", "Orca グループデータなし", "No se encontraron datos de grupos de Orca", "Données de groupes Orca introuvables", "Dados de grupos do Orca não encontrados", "Данные групп Orca не найдены", "Orca grup verileri bulunamadı", "Orca-Gruppendaten fehlen"],
  groupsBusy: ["Group database busy or SQLite unavailable", "分组数据库忙或 SQLite 不可用", "群組資料暫時讀不到，Orca 可能正在使用，或此執行環境沒有 SQLite", "그룹 DB 사용 중 또는 SQLite 없음", "グループ DB が使用中か SQLite がありません", "Base de grupos ocupada o SQLite no disponible", "Base des groupes occupée ou SQLite indisponible", "Banco de grupos ocupado ou SQLite indisponível", "База групп занята или SQLite недоступна", "Grup veritabanı meşgul veya SQLite yok", "Gruppendatenbank belegt oder SQLite fehlt"],
  cliMissing: ["Orca command not found", "找不到 orca 命令", "找不到 orca 指令", "orca 명령 없음", "orca コマンドがありません", "Comando orca no encontrado", "Commande orca introuvable", "Comando orca não encontrado", "Команда orca не найдена", "orca komutu bulunamadı", "orca-Befehl fehlt"],
  cliTimeout: ["Orca command timed out", "orca 命令超时", "orca 指令逾時", "orca 명령 시간 초과", "orca コマンドがタイムアウト", "Tiempo de espera agotado para orca", "Délai de commande orca dépassé", "Tempo do comando orca esgotado", "Истекло время команды orca", "orca komutu zaman aşımına uğradı", "Zeitüberschreitung beim orca-Befehl"],
  noBot: ["No bot linked to this row", "此行没有对应的 Bot，无法打开", "這一列沒有對應的 Bot，無法打開", "연결된 봇이 없습니다", "対応するボットがありません", "No hay bot asociado", "Aucun bot associé", "Sem bot associado", "Нет связанного бота", "Bağlı bot yok", "Kein Bot zugeordnet"],
  noFolder: ["No folder workspace", "没有文件夹工作区，无法打开", "沒有資料夾工作區，無法打開", "폴더 작업 공간 없음", "フォルダのワークスペースがありません", "Sin espacio de carpeta", "Aucun espace de dossier", "Sem espaço de pasta", "Нет рабочей области папки", "Klasör çalışma alanı yok", "Kein Ordnerarbeitsbereich"],
  noWorkspace: ["Worker workspace not found", "找不到此 worker 的工作区", "這個 worker 查不到工作區，無法打開", "작업자 작업 공간 없음", "ワーカーのワークスペースなし", "No se encontró el espacio del agente", "Espace de l’agent introuvable", "Espaço do agente não encontrado", "Рабочая область агента не найдена", "Çalışanın çalışma alanı bulunamadı", "Worker-Arbeitsbereich fehlt"],
  noHome: ["Bot Home Chat not found", "找不到此 Bot 的主对话", "查不到這個 Bot 的 Home Chat", "봇 홈 채팅 없음", "ボットのホームチャットなし", "Chat principal del bot no encontrado", "Discussion principale du bot introuvable", "Chat principal do bot não encontrado", "Главный чат бота не найден", "Bot ana sohbeti bulunamadı", "Hauptchat des Bots fehlt"],
  chatsFailed: ["Cannot read bot chats", "无法读取 Bot 对话", "讀不到這個 Bot 的對話", "봇 채팅 읽기 실패", "ボットの会話を取得できません", "Error al leer chats del bot", "Lecture des discussions du bot impossible", "Erro ao ler conversas do bot", "Ошибка чтения чатов бота", "Bot sohbetleri okunamadı", "Bot-Chats nicht lesbar"],
  chatFailed: ["Cannot open conversation", "无法打开对话", "無法打開對話", "대화 열기 실패", "会話を開けません", "No se puede abrir el chat", "Conversation inaccessible", "Erro ao abrir conversa", "Не удалось открыть чат", "Sohbet açılamadı", "Chat kann nicht geöffnet werden"],
  workspaceFailed: ["Cannot open workspace", "无法打开工作区", "打開工作區失敗", "작업 공간 열기 실패", "ワークスペースを開けません", "No se puede abrir el espacio", "Espace inaccessible", "Erro ao abrir espaço", "Не удалось открыть рабочую область", "Çalışma alanı açılamadı", "Arbeitsbereich lässt sich nicht öffnen"],
  openFailed: ["Open failed", "打开失败", "打開失敗", "열기 실패", "開けません", "Error al abrir", "Échec d’ouverture", "Erro ao abrir", "Ошибка открытия", "Açılamadı", "Öffnen fehlgeschlagen"],
  superseded: ["Another target was selected", "已选择其他目标", "已改選其他目標", "다른 대상 선택됨", "別の対象を選択しました", "Se eligió otro destino", "Autre cible sélectionnée", "Outro destino selecionado", "Выбрана другая цель", "Başka hedef seçildi", "Anderes Ziel gewählt"],
  delayed: ["Switching is taking longer and may still be in progress", "切换耗时较长，可能仍在进行中", "切換較久，可能仍在進行", "전환이 지연되고 있습니다", "切り替えに時間がかかっています", "El cambio puede seguir en curso", "Changement potentiellement toujours en cours", "A troca pode ainda estar em andamento", "Переключение может ещё продолжаться", "Geçiş henüz tamamlanmamış olabilir", "Wechsel dauert möglicherweise noch an"],
  linkFailed: ["Could not send item link", "无法发送事项链接", "無法送出項目連結", "항목 링크 전송 실패", "項目リンクの送信失敗", "No se pudo enviar el enlace", "Échec d’envoi du lien", "Falha ao enviar link", "Не удалось отправить ссылку", "Öğe bağlantısı gönderilemedi", "Eintragslink nicht gesendet"],
  missingNumber: ["Missing valid item number or bot", "缺少有效事项编号或 Bot", "缺少有效的項目編號或 Bot", "항목 번호 또는 봇 없음", "有効な項目番号またはボットなし", "Falta número válido o bot", "Numéro valide ou bot manquant", "Falta número válido ou bot", "Нет номера записи или бота", "Geçerli öğe numarası veya bot yok", "Gültige Nummer oder Bot fehlt"],
  noSession: ["Worker has no session ID", "此 worker 没有对话 ID", "這個 worker 沒有對話 id", "작업자 세션 ID 없음", "ワーカーのセッション ID なし", "Agente sin ID de sesión", "Agent sans identifiant de session", "Agente sem ID de sessão", "У агента нет ID сеанса", "Çalışanın oturum kimliği yok", "Worker ohne Sitzungs-ID"],
  queryTerminal: ["Terminal lookup failed", "查询终端失败", "查詢終端機失敗", "터미널 조회 실패", "ターミナル検索失敗", "Error al buscar terminal", "Recherche de terminal impossible", "Erro ao buscar terminal", "Ошибка поиска терминала", "Terminal sorgusu başarısız", "Terminalsuche fehlgeschlagen"],
  noTerminal: ["Worker terminal not found in workspace", "工作区中找不到此 worker 的终端", "工作區中找不到這個 worker 的終端機", "작업 공간에 작업자 터미널 없음", "ワークスペースにワーカーのターミナルなし", "Terminal del agente no encontrado", "Terminal de l’agent introuvable", "Terminal do agente não encontrado", "Терминал агента не найден", "Çalışan terminali bulunamadı", "Worker-Terminal im Arbeitsbereich fehlt"],
  focusDenied: ["Orca did not focus the terminal", "Orca 未将焦点切到该终端", "Orca 沒有把焦點切到這個終端機", "Orca가 터미널에 포커스를 주지 않음", "Orca がターミナルにフォーカスしませんでした", "Orca no enfocó el terminal", "Orca n’a pas activé le terminal", "Orca não focou o terminal", "Orca не перевела фокус на терминал", "Orca terminale odaklanmadı", "Orca hat das Terminal nicht fokussiert"],
  focusFailed: ["Terminal switch failed", "切换终端失败", "切換終端機失敗", "터미널 전환 실패", "ターミナル切替失敗", "Error al cambiar de terminal", "Échec de changement de terminal", "Falha ao trocar terminal", "Ошибка переключения терминала", "Terminal değiştirilemedi", "Terminalwechsel fehlgeschlagen"],
  conversationOpened: ["Conversation opened", "已打开对话", "已打開這個對話", "대화 열림", "会話を開きました", "Chat abierto", "Conversation ouverte", "Conversa aberta", "Чат открыт", "Sohbet açıldı", "Chat geöffnet"],
  botOpened: ["Bot conversation opened", "已打开 Bot 对话", "已打開 Bot 對話", "봇 대화 열림", "ボットとの会話を開きました", "Chat del bot abierto", "Discussion du bot ouverte", "Conversa do bot aberta", "Чат бота открыт", "Bot sohbeti açıldı", "Bot-Chat geöffnet"],

  Departments: ["Departments", "部门分组", "部門群組", "부서", "部署", "Departamentos", "Départements", "Departamentos", "Отделы", "Departmanlar", "Abteilungen"],
  Everyone: ["Everyone", "全员集合", "全員集合", "모두", "全員", "Todos", "Tout le monde", "Todos", "Все", "Herkes", "Alle"],
  Projects: ["Projects", "项目概览", "專案總覽", "프로젝트", "プロジェクト", "Proyectos", "Projets", "Projetos", "Проекты", "Projeler", "Projekte"],
  All: ["All", "全部", "全部", "전체", "すべて", "Todo", "Tout", "Tudo", "Все", "Tümü", "Alle"],
  Needsme: ["Needs me", "等我回复", "等我回覆", "내 답장 필요", "要返信", "Debo responder", "À moi de répondre", "Preciso responder", "Ждут моего ответа", "Yanıtım gerekiyor", "Antwort von mir nötig"],
  Failed: ["Failed", "失败", "失敗", "실패", "失敗", "Error", "Échec", "Falha", "Сбой", "Hata", "Fehler"],
  Working: ["Working", "进行中", "進行中", "진행 중", "進行中", "En curso", "En cours", "Em andamento", "В работе", "Devam ediyor", "In Arbeit"],
  Recent: ["Recent", "刚完成", "剛完成", "최근 완료", "最近完了", "Recién terminados", "Terminés récemment", "Concluídos recentemente", "Недавно завершены", "Yeni tamamlananlar", "Kürzlich erledigt"],
  Freecrew: ["Free crew", "自由船员", "自由船員", "자유 선원", "自由乗組員", "Tripulación libre", "Équipage libre", "Tripulação livre", "Свободный экипаж", "Serbest mürettebat", "Freie Crew"],
  AgentwithoutaresponsibleBot: ["Agent without a responsible Bot", "没有 Bot 负责的 Agent", "沒有 Bot 負責的 Agent", "담당 봇이 없는 에이전트", "担当ボットのいないエージェント", "Agente sin bot responsable", "Agent sans bot responsable", "Agente sem bot responsável", "Агент без ответственного бота", "Sorumlu botu olmayan ajan", "Agent ohne zuständigen Bot"],
  Noproject: ["No project", "未指定项目", "未標示專案", "프로젝트 없음", "プロジェクトなし", "Sin proyecto", "Sans projet", "Sem projeto", "Без проекта", "Proje yok", "Ohne Projekt"],
  Nothinghereyet: ["Nothing here yet", "暂无事项", "目前沒有項目", "항목 없음", "項目なし", "Sin elementos", "Aucun élément", "Sem itens", "Пусто", "Öğe yok", "Keine Einträge"],
  CreateyourfirstgroupinOrca: ["Create your first group in Orca", "请先在 Orca 中创建一个分组", "請先在 Orca 建立第一個群組", "Orca에서 첫 그룹을 만드세요", "Orca で最初のグループを作成してください", "Crea tu primer grupo en Orca", "Créez votre premier groupe dans Orca", "Crie seu primeiro grupo no Orca", "Создайте первую группу в Orca", "Orca’da ilk grubunuzu oluşturun", "Erste Gruppe in Orca erstellen"],
  Settings: ["Settings", "设置", "設定", "설정", "設定", "Ajustes", "Réglages", "Configurações", "Настройки", "Ayarlar", "Einstellungen"],
  Unknownagent: ["Unknown agent", "未知 Agent", "未知 Agent", "알 수 없는 에이전트", "不明なエージェント", "Agente desconocido", "Agent inconnu", "Agente desconhecido", "Неизвестный агент", "Bilinmeyen ajan", "Unbekannter Agent"],
  Couldnotopenorsave: ["Could not open or save", "打开或保存失败", "開啟或儲存失敗", "열기 또는 저장 실패", "開くか保存に失敗", "Error al abrir o guardar", "Échec d’ouverture ou d’enregistrement", "Erro ao abrir ou salvar", "Ошибка открытия или сохранения", "Açma veya kayıt hatası", "Öffnen oder Speichern fehlgeschlagen"],
  DragoruseAltarrowstoreorder: ["Drag or use Alt + arrows to reorder", "拖动或按 Alt + 方向键调整顺序", "拖曳或按 Alt 加方向鍵排序", "드래그하거나 Alt + 방향키로 순서 변경", "ドラッグまたは Alt + 矢印で並べ替え", "Reordena arrastrando o con Alt + flechas", "Réorganiser par glisser-déposer ou Alt + flèches", "Reordene arrastando ou com Alt + setas", "Измените порядок мышью или Alt + стрелки", "Sürükleyerek veya Alt + oklarla sıralayın", "Mit Ziehen oder Alt + Pfeilen sortieren"],
  Unavailablemember: ["Unavailable member", "不在 Bot 列表中的成员", "不在 Bot 清單的成員", "사용할 수 없는 멤버", "利用できないメンバー", "Miembro no disponible", "Membre indisponible", "Membro indisponível", "Участник недоступен", "Üye kullanılamıyor", "Mitglied nicht verfügbar"],
  Restoreautomaticorder: ["Restore automatic order", "恢复自动排序", "恢復自動排序", "자동 정렬 복원", "自動並べ替えに戻す", "Restaurar orden automático", "Rétablir le tri automatique", "Restaurar ordem automática", "Вернуть автосортировку", "Otomatik sıralamayı geri yükle", "Automatische Sortierung wiederherstellen"],
  AlldepartmentsarehiddenShowt: ["All departments are hidden. Show them in Settings.", "所有部门均已隐藏，请在设置中重新显示。", "所有部門都已隱藏，可在設定中重新顯示。", "모든 부서가 숨겨져 있습니다. 설정에서 표시하세요.", "すべての部署が非表示です。設定で表示できます。", "Todos los departamentos están ocultos. Actívalos en Ajustes.", "Tous les départements sont masqués. Affichez-les dans Réglages.", "Todos os departamentos estão ocultos. Exiba-os nas configurações.", "Все отделы скрыты. Покажите их в настройках.", "Tüm departmanlar gizli. Ayarlardan gösterin.", "Alle Abteilungen sind ausgeblendet. In den Einstellungen einblenden."],
  Gotosettings: ["Go to settings", "前往设置", "去設定", "설정으로 이동", "設定へ", "Ir a ajustes", "Ouvrir les réglages", "Abrir configurações", "Перейти в настройки", "Ayarlara git", "Zu den Einstellungen"],
  noneYet: ["None yet", "目前没有", "目前沒有", "현재 없음", "現在ありません", "Nada por ahora", "Aucun pour le moment", "Nada por enquanto", "Пока нет", "Henüz yok", "Derzeit keine"],
  cardsHidden: ["All cards are hidden. Use the gear to show them.", "所有卡片已隐藏，点击齿轮即可显示。", "所有卡片都已隱藏，按齒輪即可開啟。", "모든 카드가 숨겨졌습니다. 톱니바퀴를 눌러 표시하세요.", "すべてのカードが非表示です。歯車から表示できます。", "Pulsa el engranaje para mostrar las tarjetas ocultas.", "Cliquez sur la roue dentée pour afficher les cartes masquées.", "Clique na engrenagem para exibir os cartões ocultos.", "Нажмите на шестерёнку, чтобы показать скрытые карточки.", "Gizli kartları göstermek için dişliye basın.", "Zum Einblenden der Karten auf das Zahnrad klicken."],
  Ungrouped: ["Ungrouped", "未分组", "未分組", "미분류", "未分類", "Sin grupo", "Sans groupe", "Sem grupo", "Без группы", "Grupsuz", "Ohne Gruppe"],
  Botsnotyetassignedtoagroup: ["Bots not yet assigned to a group", "尚未分组的 Bot", "還沒分到群組的 Bot", "그룹 없는 봇", "未所属ボット", "Bots sin grupo", "Bots sans groupe", "Bots sem grupo", "Боты без группы", "Grupsuz botlar", "Bots ohne Gruppe"],
  Noavailablemainworkspace: [": No available main workspace", "：找不到可用的主工作区", "：查不到可開啟的主要工作區", ": 기본 작업 공간 없음", "：利用可能なメインワークスペースなし", ": Sin espacio principal disponible", " : espace principal indisponible", ": Espaço principal indisponível", ": Основная рабочая область недоступна", ": Ana çalışma alanı yok", ": Kein Hauptarbeitsbereich verfügbar"],
  Loading: ["Loading…", "加载中…", "讀取中…", "로드 중…", "読み込み中…", "Cargando…", "Chargement…", "Carregando…", "Загрузка…", "Yükleniyor…", "Laden…"],
  Close: ["Close", "关闭", "關閉", "닫기", "閉じる", "Cerrar", "Fermer", "Fechar", "Закрыть", "Kapat", "Schließen"],
  Gotoreply: ["Go to reply", "去回复", "去回覆", "답장하기", "返信する", "Responder", "Répondre", "Responder", "Ответить", "Yanıtla", "Antworten"],
  Itemdeletedormissing: ["Item deleted or missing", "事项已删除或不存在", "項目已刪除或不存在", "항목이 삭제되었거나 없습니다", "項目が削除されたか存在しません", "Elemento eliminado o inexistente", "Élément supprimé ou introuvable", "Item excluído ou inexistente", "Элемент удалён или не найден", "Öğe silindi veya bulunamadı", "Eintrag gelöscht oder nicht vorhanden"],
  Alreadyansweredornolongerwai: ["Already answered or no longer waiting", "事项已回复或无需再回复", "項目已回覆或不再需要回答", "이미 답했거나 답장이 필요 없습니다", "返信済みか返信不要です", "Ya se respondió o no requiere respuesta", "Déjà répondu ou sans réponse attendue", "Já respondido ou sem necessidade de resposta", "Ответ уже дан или не нужен", "Yanıtlandı veya artık yanıt gerekmiyor", "Schon beantwortet oder keine Antwort mehr nötig"],
  Updated: ["Updated ", "更新时间 ", "更新時間 ", "업데이트 ", "更新 ", "Actualizado ", "Mise à jour ", "Atualizado ", "Обновлено ", "Güncelleme ", "Stand "],
  ContentunavailableSelectGoto: ["Content unavailable. Select Go to reply to view it.", "无法加载内容，请点击“去回复”查看", "無法讀取內容，請按「去回覆」查看", "읽기 실패. 답장하기를 누르세요", "読み込み失敗。返信するを選択", "Error de lectura. Pulsa Responder", "Lecture impossible. Cliquez sur Répondre", "Erro de leitura. Clique em Responder", "Ошибка чтения. Нажмите «Ответить»", "Okunamadı. Yanıtla’ya basın", "Lesefehler. Antworten wählen"],
  CouldnotloaddetailsYoucansti: ["Could not load details. You can still select Go to reply.", "加载详情失败，仍可点击“去回复”。", "讀取失敗，仍可按「去回覆」。", "세부 정보를 불러오지 못했습니다. 답장하기는 가능합니다.", "詳細を読み込めません。返信することはできます。", "No se cargaron los detalles. Aún puedes pulsar Responder.", "Détails indisponibles. Vous pouvez toujours cliquer sur Répondre.", "Falha ao carregar detalhes. Ainda pode clicar em Responder.", "Не удалось загрузить детали. Можно нажать «Ответить».", "Ayrıntılar yüklenemedi. Yine de Yanıtla’ya basabilirsiniz.", "Details konnten nicht geladen werden. Antworten ist weiterhin möglich."],
  Gotoreplyopenstheitempageori: ["Go to reply opens the item page or, if unavailable, the conversation.", "点击“去回复”打开事项页面，若无法打开则进入对话。", "按「去回覆」開啟項目頁，無法開啟時改用對話。", "답장하기는 항목 페이지를 열고, 열 수 없으면 대화를 엽니다.", "返信すると項目ページを開き、開けない場合は会話を開きます。", "Responder abre el elemento o, si no está disponible, el chat.", "Répondre ouvre la page de l’élément ou, à défaut, la conversation.", "Responder abre o item ou, se indisponível, a conversa.", "Откроется страница элемента, а если она недоступна — чат.", "Yanıtla, öğe sayfasını açar. Sayfa yoksa sohbeti açar.", "Antworten öffnet die Eintragsseite. Ist sie nicht verfügbar, öffnet sich der Chat."],
  Resizeinbox: ["Resize inbox", "调整收件箱高度", "調整信箱高度", "받은편지함 높이 조절", "受信箱の高さを調整", "Ajustar altura de la bandeja", "Redimensionner la boîte de réception", "Ajustar altura da caixa de entrada", "Изменить высоту входящих", "Gelen kutusunu boyutlandır", "Postfachhöhe ändern"],
  old: [" old", " 旧", " 舊", " 이전", " 旧", " anterior", " ancien", " antigo", " устар.", " eski", " alt"],
  Incompletedata: ["Incomplete data", "数据不完整", "資料不完整", "데이터 불완전", "データ不足", "Datos incompletos", "Données incomplètes", "Dados incompletos", "Неполные данные", "Eksik veri", "Daten unvollständig"],
  Pinbots: ["Pin bots", "置顶 Bot", "加人到最上面", "봇 고정", "ボットを固定", "Fijar bots", "Épingler des bots", "Fixar bots", "Закрепить ботов", "Bot sabitle", "Bots anheften"],
  Keepatleastonefirstmate: ["Keep at least one first mate", "至少保留一位大副", "至少要保留一位大副", "일등항해사를 한 명 이상 유지하세요", "副官を1人以上残してください", "Conserva al menos un primer oficial", "Gardez au moins un second", "Mantenha pelo menos um imediato", "Оставьте хотя бы одного старпома", "En az bir ikinci kaptan bırakın", "Mindestens einen Ersten Offizier behalten"],
  Couldnotsavedividerposition: ["Could not save divider position", "无法保存分隔线位置", "無法儲存分隔線位置", "구분선 위치 저장 실패", "仕切り位置の保存に失敗しました", "No se guardó la posición del separador", "Position du séparateur non enregistrée", "Erro ao salvar a posição do divisor", "Не удалось сохранить положение разделителя", "Ayırıcı konumu kaydedilemedi", "Position der Trennlinie nicht gespeichert"],
  SavefailedChangesreverted: ["Save failed. Changes reverted.", "保存设置失败，已撤销更改", "設定儲存失敗，已還原", "저장 실패. 복원됨", "保存失敗。変更を戻しました", "Error al guardar. Cambios revertidos", "Échec de sauvegarde. Modifications annulées", "Falha ao salvar. Alterações revertidas", "Ошибка сохранения. Изменения отменены", "Kaydedilemedi. Geri alındı", "Speichern fehlgeschlagen. Änderungen verworfen"],
  ResetfailedPrevioussettingsr: ["Reset failed. Previous settings retained.", "重置失败，已保留原设置", "重新設定失敗，保留原設定", "초기화 실패. 설정 유지", "リセット失敗。設定を維持", "Error al restablecer. Ajustes intactos", "Échec de réinitialisation. Réglages conservés", "Erro ao redefinir. Ajustes mantidos", "Ошибка сброса. Настройки сохранены", "Sıfırlanamadı. Ayarlar korundu", "Zurücksetzen fehlgeschlagen. Optionen beibehalten"],
  Choosevisibledepartments: ["Choose visible cards", "选择要显示的卡片", "選擇要顯示的卡片", "표시할 카드 선택", "表示するカードを選択", "Elegir tarjetas visibles", "Choisir les cartes visibles", "Escolher cartões visíveis", "Выберите видимые карточки", "Görünür kartları seçin", "Sichtbare Karten wählen"],
  members: [" members", " 人", " 人", " 명", " 人", " miembros", " membres", " membros", " участников", " üye", " Mitglieder"],
  Restoreoriginaldepartmentord: ["Restore original department order", "恢复部门默认顺序", "恢復部門原本順序", "원래 부서 순서 복원", "部署を元の順序に戻す", "Restaurar orden original de departamentos", "Rétablir l’ordre initial des départements", "Restaurar ordem original dos departamentos", "Вернуть исходный порядок отделов", "İlk departman sırasını geri yükle", "Ursprüngliche Abteilungsreihenfolge wiederherstellen"],
  Reset: ["Reset", "重置", "重新設定", "초기화", "リセット", "Restablecer", "Réinitialiser", "Redefinir", "Сброс", "Sıfırla", "Zurücksetzen"],
  OnlyCaptainRoomchoicesandrea: ["Only CaptainRoom choices and read marks are cleared. Orca bots, groups and items stay unchanged.", "仅清除船长室的设置和已读标记，不影响 Orca 中的 Bot、分组和事项。", "只清除船長室的選擇與已看過的記號，不影響 Orca 的 Bot、群組和項目。", "선장실의 설정과 읽음 표시만 지웁니다. Orca 봇, 그룹, 항목은 유지됩니다.", "船長室の設定と既読マークだけを消去します。Orca のボット、グループ、項目は変わりません。", "Solo se borran los ajustes y las marcas de lectura de CaptainRoom. Los bots, grupos y elementos de Orca no cambian.", "Seuls les réglages et les marques de lecture de CaptainRoom sont effacés. Les bots, groupes et éléments d’Orca restent intacts.", "Só apaga configurações e marcas de leitura do CaptainRoom. Bots, grupos e itens do Orca não mudam.", "Удаляются только настройки CaptainRoom и отметки чтения. Боты, группы и элементы Orca не изменятся.", "Yalnızca CaptainRoom ayarları ve okundu işaretleri silinir. Orca botları, grupları ve öğeleri değişmez.", "Nur Einstellungen und Lesemarkierungen von CaptainRoom werden gelöscht. Bots, Gruppen und Einträge in Orca bleiben unverändert."],
  Cancel: ["Cancel", "取消", "取消", "취소", "取消", "Cancelar", "Annuler", "Cancelar", "Отмена", "İptal", "Abbrechen"],
  Confirmreset: ["Confirm reset", "确认重置", "確認重新設定", "초기화 확인", "リセットを確認", "Confirmar restablecimiento", "Confirmer la réinitialisation", "Confirmar redefinição", "Подтвердить сброс", "Sıfırlamayı onayla", "Zurücksetzen bestätigen"],
  ResetCaptainRoom: ["Reset CaptainRoom", "重置船长室", "重新設定船長室", "선장실 초기화", "船長室をリセット", "Restablecer CaptainRoom", "Réinitialiser CaptainRoom", "Redefinir CaptainRoom", "Сбросить CaptainRoom", "CaptainRoom’u sıfırla", "CaptainRoom zurücksetzen"],
  Choosefirstmates: ["Choose first mates", "选择大副", "選大副", "일등항해사 선택", "副官を選択", "Elegir primeros oficiales", "Choisir les seconds", "Escolher imediatos", "Выберите старпомов", "İkinci kaptanları seçin", "Erste Offiziere wählen"],
  EnterCaptainRoom: ["Enter CaptainRoom", "进入船长室", "進入船長室", "선장실 입장", "船長室に入る", "Entrar en CaptainRoom", "Entrer dans CaptainRoom", "Entrar no CaptainRoom", "Войти в CaptainRoom", "CaptainRoom’a gir", "CaptainRoom betreten"],
  PininselectionorderChooseatl: ["Pin in selection order. Choose at least one.", "按选择顺序置顶，请至少选择一位", "依勾選順序固定，至少選一位", "선택 순서로 고정합니다. 하나 이상 선택하세요.", "選択順に固定。最低1つ選択してください。", "Se fijan en orden. Elige al menos uno.", "Épinglés dans l’ordre choisi. Sélectionnez au moins un bot.", "Fixados na ordem escolhida. Selecione pelo menos um.", "Порядок по выбору. Выберите хотя бы одного бота.", "Seçim sırasıyla sabitlenir. En az birini seçin.", "Anheften in Auswahlreihenfolge. Mindestens einen wählen."],
  Displaymodes: ["Display modes", "显示模式", "顯示模式", "보기", "表示モード", "Vistas", "Vues", "Modos", "Виды", "Görünümler", "Ansichten"],
  CreateabotinOrca: ["Create a bot in Orca", "请先在 Orca 中创建 Bot", "請先在 Orca 建立 Bot", "Orca에서 봇 만들기", "Orca でボットを作成", "Crea un bot en Orca", "Créez un bot dans Orca", "Crie um bot no Orca", "Создайте бота в Orca", "Orca’da bot oluşturun", "Bot in Orca erstellen"],
  Back: ["Back", "上一步", "上一步", "뒤로", "戻る", "Atrás", "Retour", "Voltar", "Назад", "Geri", "Zurück"],
  Next: ["Next", "下一步", "下一步", "다음", "次へ", "Siguiente", "Suivant", "Avançar", "Далее", "İleri", "Weiter"],
  now: ["now", "刚刚", "剛剛", "방금", "今", "ahora", "maintenant", "agora", "сейчас", "şimdi", "jetzt"],
  d: ["1d", "昨天", "昨天", "어제", "昨日", "ayer", "hier", "ontem", "вчера", "dün", "gestern"],
  Timeunknown: ["Time unknown", "时间未知", "時間不明", "시간 미상", "時刻不明", "Hora desconocida", "Heure inconnue", "Hora desconhecida", "Время неизвестно", "Saat bilinmiyor", "Zeit unbekannt"],
  Pinnedbots: ["Pinned bots", "已置顶的 Bot", "固定在最上面", "고정된 봇", "固定したボット", "Bots fijados", "Bots épinglés", "Bots fixados", "Закреплённые боты", "Sabitlenen botlar", "Angeheftete Bots"],
  BackAlt: ["Back", "返回", "返回", "뒤로", "戻る", "Atrás", "Retour", "Voltar", "Назад", "Geri", "Zurück"],
  CaptainRoom: ["CaptainRoom", "船长室", "船長室", "선장실", "船長室", "CaptainRoom", "CaptainRoom", "CaptainRoom", "CaptainRoom", "CaptainRoom", "CaptainRoom"],
  FirstmatemissingChooseagain: ["First mate missing. Choose again", "找不到大副，请重新选择", "找不到大副，重新選擇", "일등항해사를 찾을 수 없습니다. 다시 선택하세요", "副官が見つかりません。選び直してください", "Falta un primer oficial. Elige de nuevo", "Second introuvable. Choisissez à nouveau", "Imediato ausente. Escolha novamente", "Старпом не найден. Выберите снова", "İkinci kaptan yok. Tekrar seçin", "Erster Offizier fehlt. Neu wählen"],
  Missingbot: ["Missing bot", "找不到 Bot", "找不到 Bot", "봇 없음", "ボットなし", "Falta un bot", "Bot absent", "Bot ausente", "Нет бота", "Bot yok", "Bot fehlt"],
  Remove: ["Remove ", "移除 ", "移除 ", "제거 ", "削除 ", "Quitar ", "Retirer ", "Remover ", "Удалить ", "Kaldır ", "Entfernen "],
  Somefirstmatesareunavailable: ["Some first mates are unavailable", "部分大副不可用", "部分大副找不到", "일부 일등항해사를 사용할 수 없습니다", "一部の副官が利用できません", "Algunos primeros oficiales no están disponibles", "Certains seconds sont indisponibles", "Alguns imediatos estão indisponíveis", "Некоторые старпомы недоступны", "Bazı ikinci kaptanlar kullanılamıyor", "Einige Erste Offiziere sind nicht verfügbar"],
  Updatelist: ["Update list", "刷新列表", "更新名單", "목록 새로 고침", "一覧を更新", "Actualizar lista", "Actualiser la liste", "Atualizar lista", "Обновить список", "Listeyi yenile", "Liste aktualisieren"],
  Readfailedretrying: ["Read failed, retrying", "读取失败，正在重试", "讀取失敗，稍後重試", "읽기 실패. 재시도 중", "読み込み失敗。再試行中", "Error de lectura. Reintentando", "Échec de lecture. Nouvel essai", "Erro de leitura. Tentando novamente", "Ошибка чтения. Повтор", "Okunamadı. Yeniden deneniyor", "Lesefehler. Neuer Versuch"],
  Disconnecteddatamaybestale: ["Disconnected, data may be stale", "连接已断开，数据可能已过期", "連線中斷，資料可能已過期", "연결이 끊겨 데이터가 오래되었을 수 있습니다", "接続が切れました。データが古い可能性があります", "Sin conexión. Los datos podrían estar desactualizados", "Connexion perdue. Les données peuvent être obsolètes", "Sem conexão. Os dados podem estar desatualizados", "Нет связи. Данные могут устареть", "Bağlantı kesildi. Veriler eski olabilir", "Verbindung getrennt. Daten eventuell veraltet"],
  Switching: ["Switching…", "正在切换…", "切換中…", "전환 중…", "切替中…", "Cambiando…", "Changement…", "Alterando…", "Переключение…", "Geçiş…", "Wechsel…"],
  Onlyworkspaceopened: ["Only workspace opened", "仅打开了工作区", "僅開啟工作區", "작업 공간만 열림", "ワークスペースのみ開きました", "Solo se abrió el espacio de trabajo", "Seul l’espace de travail a été ouvert", "Apenas o espaço de trabalho foi aberto", "Открыта только рабочая область", "Yalnızca çalışma alanı açıldı", "Nur Arbeitsbereich geöffnet"],
  Usingconversation: ["Using conversation", "改用对话", "改用對話", "대화로 이동", "会話に移動", "Usando el chat", "Ouverture du chat", "Usando conversa", "Переход в чат", "Sohbete geçiliyor", "Zum Chat"],
  SentRetryifneeded: ["Sent. Retry if needed", "已发送，如未打开请重试", "已送出，若沒有打開請再按一次", "전송됨. 열리지 않으면 재시도", "送信済み。開かない場合は再試行", "Enviado. Si no abre, reintenta", "Envoyé. Réessayez si nécessaire", "Enviado. Se não abrir, tente novamente", "Отправлено. Если не открылось, повторите", "Gönderildi. Açılmazsa tekrar deneyin", "Gesendet. Bei Bedarf erneut versuchen"],
  Attachments: ["Attachments", "附件", "附件", "첨부", "添付", "Adjuntos", "Pièces jointes", "Anexos", "Вложения", "Ekler", "Anhänge"],
  Tasks: ["Tasks", "任务", "工作", "작업", "タスク", "Tareas", "Tâches", "Tarefas", "Задачи", "Görevler", "Aufgaben"],
}

// Counts are labels rather than inflected sentences outside English.
function workerSummary(locale, workers, tasks) {
  const zh = locale === 'zh' || locale === 'zh-Hant'
  if (tasks == null) return zh ? workers + ' 位 worker：' :
    locale === 'en' ? workers + ' workers: ' : 'Worker ×' + workers + ' · '
  if (zh) return workers + ' 位 worker，' + tasks + (locale === 'zh' ? ' 项工作' : ' 項工作')
  if (locale === 'en') return workers + (workers === 1 ? ' worker, ' : ' workers, ') +
    tasks + (tasks === 1 ? ' task' : ' tasks')
  return 'Worker ×' + workers + ' · ' + messages.Tasks[languages.indexOf(locale)] + ' ×' + tasks
}
function elapsed(locale, n, unit) {
  if (locale === 'zh-Hant' && unit !== 'day') return n + (unit === 'hour' ? ' 小時前' : ' 分鐘前')
  return new Intl.RelativeTimeFormat(locale, { style: 'narrow' }).format(-n, unit)
}
function memberCount(locale, count) {
  const category = new Intl.PluralRules(locale).select(count)
  const form = {
    en: {one: ' member'}, es: {one: ' miembro'}, fr: {one: ' membre'},
    pt: {one: ' membro'}, de: {one: ' Mitglied'}, ru: {one: ' участник', few: ' участника'}
  }
  return count + (form[locale]?.[category] ?? messages.members[languages.indexOf(locale)])
}

function noticeText(notice) {
  return (notice || '').split('；').filter(Boolean).map(entry => {
    const [code, detail] = entry.split(':')
    if (!Object.hasOwn(messages, code)) return t('Incompletedata')
    return t(code) + (detail ? ' (' + detail + ')' : '')
  }).join(traditional ? '；' : ' · ')
}
function openMessage(result, target) {
  const text = Object.hasOwn(messages, result.message) ? t(result.message) : t('openFailed')
  if (result.message === 'noFolder') return '「' + target.name + '」' + text
  if (result.code === 'workspace') return traditional
    ? '只打開了工作區（' + text + '），不是這個 worker 的對話'
    : t('Onlyworkspaceopened') + ' · ' + text
  if (!result.fallback) return text
  return t(result.fallback) + (traditional ? '，改用對話。' : ' · ' + t('Usingconversation') + ' · ') + text
}
function missing(key) {
  return traditional || locale === 'zh' ? '（' + t(key) + '）' : '(' + t(key) + ')'
}

function crestKind(name) {
  return  /開發|軟體|\bdev\b/i.test(name)
    ? 'dev'
    : /影音|影片|\bvideo\b/i.test(name)
      ? 'video'
      : /直播|\b(?:vtube|live)\b/i.test(name)
        ? 'live'
        : 'general'
}
