const languages = ['en','zh','zh-Hant','ko','ja','es','fr','pt','ru','tr','de']
function language(tag) {
  const code = String(tag).toLowerCase().replaceAll('_','-')
  if (/^zh-(tw|hk|hant)($|-)/.test(code)) return 'zh-Hant'
  const base = code.split('-')[0]
  return languages.includes(base) ? base : 'en'
}
const messages = {
  Departments: ["Departments", "部门群组", "部門群組", "부서", "部署", "Equipos", "Équipes", "Equipes", "Отделы", "Ekipler", "Teams"],
  Everyone: ["Everyone", "全员集合", "全員集合", "전체", "全員", "Todos", "Tous", "Todos", "Все", "Herkes", "Alle"],
  Projects: ["Projects", "专案总览", "專案總覽", "프로젝트", "案件", "Proyectos", "Projets", "Projetos", "Проекты", "Projeler", "Projekte"],
  All: ["All", "全部", "全部", "전체", "すべて", "Todo", "Tout", "Tudo", "Все", "Tümü", "Alle"],
  Needsme: ["Needs me", "等我回覆", "等我回覆", "답장", "要返信", "Responder", "Répondre", "Responder", "Ответить", "Yanıtla", "Antwort"],
  Failed: ["Failed", "失败", "失敗", "실패", "失敗", "Error", "Échec", "Falha", "Сбой", "Hata", "Fehler"],
  Working: ["Working", "进行中", "進行中", "진행", "進行中", "En curso", "En cours", "Ativo", "В работе", "Etkin", "Aktiv"],
  Recent: ["Recent", "刚完成", "剛完成", "완료", "完了", "Reciente", "Récent", "Recente", "Готово", "Son", "Fertig"],
  Freecrew: ["Free crew", "自由船员", "自由船員", "자유 선원", "フリー乗員", "Tripulación libre", "Équipage libre", "Tripulação livre", "Свободные", "Serbest ekip", "Freie Crew"],
  AgentwithoutaresponsibleBot: ["Agent without a responsible Bot", "没有 Bot 负责的 Agent", "沒有 Bot 負責的 Agent", "담당 봇 없는 에이전트", "担当ボットなし", "Agente sin bot", "Agent sans bot", "Agente sem bot", "Агент без бота", "Botsuz ajan", "Agent ohne Bot"],
  Noproject: ["No project", "未标示专案", "未標示專案", "프로젝트 없음", "案件なし", "Sin proyecto", "Sans projet", "Sem projeto", "Без проекта", "Proje yok", "Ohne Projekt"],
  Nothinghereyet: ["Nothing here yet", "目前没有项目", "目前沒有項目", "항목 없음", "項目なし", "Sin elementos", "Aucun élément", "Sem itens", "Пусто", "Öğe yok", "Keine Einträge"],
  CreateyourfirstgroupinOrca: ["Create your first group in Orca", "请先在 Orca 建立第一个群组", "請先在 Orca 建立第一個群組", "Orca에서 그룹 만들기", "Orca でグループを作成", "Crea un grupo en Orca", "Créez un groupe dans Orca", "Crie um grupo no Orca", "Создайте группу в Orca", "Orca’da grup oluşturun", "Gruppe in Orca erstellen"],
  Settings: ["Settings", "设定", "設定", "설정", "設定", "Ajustes", "Réglages", "Ajustes", "Настройки", "Ayarlar", "Optionen"],
  Unknownagent: ["Unknown agent", "未知 Agent", "未知 Agent", "알 수 없는 에이전트", "不明なエージェント", "Agente desconocido", "Agent inconnu", "Agente desconhecido", "Неизвестный агент", "Bilinmeyen ajan", "Unbekannter Agent"],
  separator: [", ", "、", "、", ", ", "、", ", ", ", ", ", ", ", ", ", ", ", "],
  Couldnotopenorsave: ["Could not open or save", "开启或储存失败", "開啟或儲存失敗", "열기 또는 저장 실패", "開くか保存に失敗", "Error al abrir o guardar", "Échec d’ouverture ou d’enregistrement", "Erro ao abrir ou salvar", "Ошибка открытия или сохранения", "Açma veya kayıt hatası", "Öffnen oder Speichern fehlgeschlagen"],
  DragoruseAltarrowstoreorder: ["Drag or use Alt + arrows to reorder", "拖曳或按 Alt 加方向键排序", "拖曳或按 Alt 加方向鍵排序", "드래그 또는 Alt + 방향키", "ドラッグまたは Alt + 矢印で並べ替え", "Arrastra o usa Alt + flechas", "Glisser ou Alt + flèches", "Arraste ou use Alt + setas", "Перетащите или Alt + стрелки", "Sürükleyin veya Alt + oklar", "Ziehen oder Alt + Pfeile"],
  Unavailablemember: ["Unavailable member", "不在 Bot 清单的成员", "不在 Bot 清單的成員", "없는 멤버", "不明なメンバー", "Miembro ausente", "Membre absent", "Membro ausente", "Участник недоступен", "Üye yok", "Mitglied fehlt"],
  Restoreautomaticorder: ["Restore automatic order", "恢复自动排序", "恢復自動排序", "자동 정렬 복원", "自動順に戻す", "Restaurar orden automático", "Rétablir le tri automatique", "Restaurar ordem automática", "Автосортировка", "Otomatik sırala", "Automatisch sortieren"],
  AlldepartmentsarehiddenShowt: ["All departments are hidden. Show them in Settings.", "所有部门都已隐藏，可在设定中重新显示。", "所有部門都已隱藏，可在設定中重新顯示。", "설정에서 부서를 표시하세요", "設定で部署を表示してください", "Activa equipos en Ajustes", "Activez les équipes dans Réglages", "Ative equipes em Ajustes", "Включите отделы в настройках", "Ayarlardan ekipleri gösterin", "Teams in Optionen einblenden"],
  Gotosettings: ["Go to settings", "去设定", "去設定", "설정", "設定", "Ajustes", "Réglages", "Ajustes", "Настройки", "Ayarlar", "Optionen"],
  Ungrouped: ["Ungrouped", "未分组", "未分組", "미분류", "未分類", "Sin grupo", "Sans groupe", "Sem grupo", "Без группы", "Grupsuz", "Ohne Gruppe"],
  Botsnotyetassignedtoagroup: ["Bots not yet assigned to a group", "还没分到群组的 Bot", "還沒分到群組的 Bot", "그룹 없는 봇", "未所属ボット", "Bots sin grupo", "Bots sans groupe", "Bots sem grupo", "Боты без группы", "Grupsuz botlar", "Bots ohne Gruppe"],
  Noavailablemainworkspace: [": No available main workspace", "：查不到可开启的主要工作区", "：查不到可開啟的主要工作區", ": 작업 공간 없음", "：ワークスペースなし", ": Sin espacio de trabajo", " : espace indisponible", ": Sem espaço de trabalho", ": Нет рабочей области", ": Çalışma alanı yok", ": Kein Arbeitsbereich"],
  Loading: ["Loading…", "读取中…", "讀取中…", "로드 중…", "読み込み中…", "Cargando…", "Chargement…", "Carregando…", "Загрузка…", "Yükleniyor…", "Laden…"],
  Close: ["Close", "关闭", "關閉", "닫기", "閉じる", "Cerrar", "Fermer", "Fechar", "Закрыть", "Kapat", "Schließen"],
  Gotoreply: ["Go to reply", "去回覆", "去回覆", "답장하기", "返信する", "Responder", "Répondre", "Responder", "Ответить", "Yanıtla", "Antworten"],
  Itemdeletedormissing: ["Item deleted or missing", "项目已删除或不存在", "項目已刪除或不存在", "항목 없음", "項目がありません", "Elemento inexistente", "Élément introuvable", "Item ausente", "Элемент не найден", "Öğe bulunamadı", "Eintrag fehlt"],
  Alreadyansweredornolongerwai: ["Already answered or no longer waiting", "项目已回覆或不再需要回答", "項目已回覆或不再需要回答", "답장 불필요", "返信不要", "Ya no requiere respuesta", "Réponse inutile", "Sem necessidade de resposta", "Ответ не нужен", "Yanıt gerekmiyor", "Keine Antwort nötig"],
  Updated: ["Updated ", "更新时间 ", "更新時間 ", "업데이트 ", "更新 ", "Actualizado ", "Mise à jour ", "Atualizado ", "Обновлено ", "Güncelleme ", "Stand "],
  ContentunavailableSelectGoto: ["Content unavailable. Select Go to reply to view it.", "无法读取内容，请按「去回覆」查看", "無法讀取內容，請按「去回覆」查看", "읽기 실패. 답장하기를 누르세요", "読み込み失敗。返信するを選択", "Error de lectura. Pulsa Responder", "Lecture impossible. Cliquez sur Répondre", "Erro de leitura. Clique em Responder", "Ошибка чтения. Нажмите «Ответить»", "Okunamadı. Yanıtla’ya basın", "Lesefehler. Antworten wählen"],
  CouldnotloaddetailsYoucansti: ["Could not load details. You can still select Go to reply.", "读取失败，仍可按「去回覆」。", "讀取失敗，仍可按「去回覆」。", "읽기 실패. 답장하기를 누르세요", "読み込み失敗。返信するを選択", "Error de lectura. Pulsa Responder", "Lecture impossible. Cliquez sur Répondre", "Erro de leitura. Clique em Responder", "Ошибка чтения. Нажмите «Ответить»", "Okunamadı. Yanıtla’ya basın", "Lesefehler. Antworten wählen"],
  Gotoreplyopenstheitempageori: ["Go to reply opens the item page or, if unavailable, the conversation.", "按「去回覆」开启项目页，无法开启时改用对话。", "按「去回覆」開啟項目頁，無法開啟時改用對話。", "답장하면 항목 또는 대화가 열립니다", "返信で項目または会話を開きます", "Responder abre el elemento o el chat", "Répondre ouvre l’élément ou le chat", "Responder abre o item ou a conversa", "Откроется элемент или чат", "Yanıtla öğeyi veya sohbeti açar", "Antworten öffnet Eintrag oder Chat"],
  Resizeinbox: ["Resize inbox", "调整信箱高度", "調整信箱高度", "받은편지함 높이", "受信箱の高さ", "Altura de bandeja", "Hauteur de boîte", "Altura da caixa", "Высота почты", "Gelen kutusu yüksekliği", "Postfachhöhe"],
  old: [" old", " 旧", " 舊", " 이전", " 旧", " anterior", " ancien", " antigo", " устар.", " eski", " alt"],
  Incompletedata: ["Incomplete data", "资料不完整", "資料不完整", "데이터 불완전", "データ不足", "Datos incompletos", "Données incomplètes", "Dados incompletos", "Неполные данные", "Eksik veri", "Daten unvollständig"],
  Pinbots: ["Pin bots", "加人到最上面", "加人到最上面", "봇 고정", "ボットを固定", "Fijar bots", "Épingler des bots", "Fixar bots", "Закрепить ботов", "Bot sabitle", "Bots anheften"],
  Keepatleastonefirstmate: ["Keep at least one first mate", "至少要保留一位大副", "至少要保留一位大副", "봇 하나 이상 유지", "最低1つ必要", "Conserva al menos un bot", "Gardez au moins un bot", "Mantenha pelo menos um bot", "Оставьте хотя бы одного бота", "En az bir bot tutun", "Mindestens einen Bot behalten"],
  Couldnotsavedividerposition: ["Could not save divider position", "无法储存分隔线位置", "無法儲存分隔線位置", "구분선 저장 실패", "仕切り位置の保存失敗", "Error al guardar la posición", "Position non enregistrée", "Erro ao salvar posição", "Позиция не сохранена", "Konum kaydedilemedi", "Position nicht gespeichert"],
  SavefailedChangesreverted: ["Save failed. Changes reverted.", "设定储存失败，已还原", "設定儲存失敗，已還原", "저장 실패. 복원됨", "保存失敗。変更を戻しました", "Error al guardar. Cambios revertidos", "Échec de sauvegarde. Modifications annulées", "Falha ao salvar. Alterações revertidas", "Ошибка сохранения. Изменения отменены", "Kaydedilemedi. Geri alındı", "Speichern fehlgeschlagen. Änderungen verworfen"],
  ResetfailedPrevioussettingsr: ["Reset failed. Previous settings retained.", "重新设定失败，保留原设定", "重新設定失敗，保留原設定", "초기화 실패. 설정 유지", "リセット失敗。設定を維持", "Error al restablecer. Ajustes intactos", "Échec de réinitialisation. Réglages conservés", "Erro ao redefinir. Ajustes mantidos", "Ошибка сброса. Настройки сохранены", "Sıfırlanamadı. Ayarlar korundu", "Zurücksetzen fehlgeschlagen. Optionen beibehalten"],
  Choosevisibledepartments: ["Choose visible departments", "选择要显示的部门", "選擇要顯示的部門", "표시할 부서", "表示する部署", "Equipos visibles", "Équipes visibles", "Equipes visíveis", "Видимые отделы", "Görünen ekipler", "Sichtbare Teams"],
  members: [" members", " 人", " 人", " 명", " 人", " 👤", " 👤", " 👤", " 👤", " 👤", " 👤"],
  Restoreoriginaldepartmentord: ["Restore original department order", "恢复部门原本顺序", "恢復部門原本順序", "부서 순서 복원", "部署順を戻す", "Restaurar orden de equipos", "Rétablir l’ordre des équipes", "Restaurar ordem das equipes", "Вернуть порядок отделов", "Ekip sırasını geri yükle", "Teamreihenfolge wiederherstellen"],
  Reset: ["Reset", "重新设定", "重新設定", "초기화", "リセット", "Restablecer", "Réinitialiser", "Redefinir", "Сброс", "Sıfırla", "Zurücksetzen"],
  OnlyCaptainRoomchoicesandrea: ["Only CaptainRoom choices and read marks are cleared. Orca bots, groups and items stay unchanged.", "只清除船长室的选择与已看过的记号，不影响 Orca 的 Bot、群组和项目。", "只清除船長室的選擇與已看過的記號，不影響 Orca 的 Bot、群組和項目。", "선택과 읽음 표시만 지웁니다. Orca 데이터는 유지됩니다.", "選択と既読だけを消去します。Orca のデータは変わりません。", "Solo se borran elecciones y marcas de lectura. Orca no cambia.", "Seuls les choix et marques de lecture sont effacés. Orca reste intact.", "Só apaga escolhas e marcas de leitura. Orca não muda.", "Удаляются только настройки панели и отметки чтения. Данные Orca сохраняются.", "Yalnızca seçimler ve okundu işaretleri silinir. Orca değişmez.", "Nur Auswahl und Lesemarkierungen werden gelöscht. Orca bleibt unverändert."],
  Cancel: ["Cancel", "取消", "取消", "취소", "取消", "Cancelar", "Annuler", "Cancelar", "Отмена", "İptal", "Abbrechen"],
  Confirmreset: ["Confirm reset", "确认重新设定", "確認重新設定", "초기화 확인", "リセットを確認", "Confirmar", "Confirmer", "Confirmar", "Подтвердить", "Onayla", "Bestätigen"],
  ResetCaptainRoom: ["Reset CaptainRoom", "重新设定船长室", "重新設定船長室", "초기화", "リセット", "Restablecer", "Réinitialiser", "Redefinir", "Сброс", "Sıfırla", "Zurücksetzen"],
  Choosefirstmates: ["Choose first mates", "选大副", "選大副", "봇 선택", "ボット選択", "Elegir bots", "Choisir les bots", "Escolher bots", "Выберите ботов", "Bot seç", "Bots auswählen"],
  EnterCaptainRoom: ["Enter CaptainRoom", "进入船长室", "進入船長室", "열기", "開く", "Abrir", "Ouvrir", "Abrir", "Открыть", "Aç", "Öffnen"],
  PininselectionorderChooseatl: ["Pin in selection order. Choose at least one.", "依勾选顺序固定，至少选一位", "依勾選順序固定，至少選一位", "선택 순서로 고정합니다. 하나 이상 선택하세요.", "選択順に固定。最低1つ選択してください。", "Se fijan en orden. Elige al menos uno.", "Épinglés dans l’ordre choisi. Sélectionnez au moins un bot.", "Fixados na ordem escolhida. Selecione pelo menos um.", "Порядок по выбору. Выберите хотя бы одного бота.", "Seçim sırasıyla sabitlenir. En az birini seçin.", "Anheften in Auswahlreihenfolge. Mindestens einen wählen."],
  Displaymodes: ["Display modes", "显示模式", "顯示模式", "보기", "表示モード", "Vistas", "Vues", "Modos", "Виды", "Görünümler", "Ansichten"],
  CreateabotinOrca: ["Create a bot in Orca", "请先在 Orca 建立 Bot", "請先在 Orca 建立 Bot", "Orca에서 봇 만들기", "Orca でボットを作成", "Crea un bot en Orca", "Créez un bot dans Orca", "Crie um bot no Orca", "Создайте бота в Orca", "Orca’da bot oluşturun", "Bot in Orca erstellen"],
  Back: ["Back", "上一步", "上一步", "뒤로", "戻る", "Atrás", "Retour", "Voltar", "Назад", "Geri", "Zurück"],
  Next: ["Next", "下一步", "下一步", "다음", "次へ", "Siguiente", "Suivant", "Avançar", "Далее", "İleri", "Weiter"],
  now: ["now", "刚刚", "剛剛", "방금", "今", "ahora", "maintenant", "agora", "сейчас", "şimdi", "jetzt"],
  d: ["1d", "昨天", "昨天", "어제", "昨日", "ayer", "hier", "ontem", "вчера", "dün", "gestern"],
  Timeunknown: ["Time unknown", "时间不明", "時間不明", "시간 미상", "時刻不明", "Hora desconocida", "Heure inconnue", "Hora desconhecida", "Время неизвестно", "Saat bilinmiyor", "Zeit unbekannt"],
  Pinnedbots: ["Pinned bots", "固定在最上面", "固定在最上面", "고정된 봇", "固定済み", "Fijados", "Épinglés", "Fixados", "Закреплены", "Sabitlenenler", "Angeheftet"],
  BackAlt: ["Back", "返回", "返回", "뒤로", "戻る", "Atrás", "Retour", "Voltar", "Назад", "Geri", "Zurück"],
  CaptainRoom: ["CaptainRoom", "船长室", "船長室", "선장실", "船長室", "CaptainRoom", "CaptainRoom", "CaptainRoom", "CaptainRoom", "CaptainRoom", "CaptainRoom"],
  FirstmatemissingChooseagain: ["First mate missing. Choose again", "找不到大副，重新选择", "找不到大副，重新選擇", "봇 없음. 다시 선택", "ボットなし。再選択", "Falta un bot. Elige otro", "Bot absent. Choisissez à nouveau", "Bot ausente. Escolha outro", "Нет бота. Выберите снова", "Bot yok. Tekrar seçin", "Bot fehlt. Neu wählen"],
  Missingbot: ["Missing bot", "找不到 Bot", "找不到 Bot", "봇 없음", "ボットなし", "Falta un bot", "Bot absent", "Bot ausente", "Нет бота", "Bot yok", "Bot fehlt"],
  Remove: ["Remove ", "移除 ", "移除 ", "제거 ", "削除 ", "Quitar ", "Retirer ", "Remover ", "Удалить ", "Kaldır ", "Entfernen "],
  Somefirstmatesareunavailable: ["Some first mates are unavailable", "部分大副找不到", "部分大副找不到", "일부 봇 없음", "一部のボットなし", "Faltan bots", "Bots manquants", "Faltam bots", "Некоторые боты отсутствуют", "Bazı botlar yok", "Einige Bots fehlen"],
  Updatelist: ["Update list", "更新名单", "更新名單", "목록 갱신", "一覧更新", "Actualizar", "Actualiser", "Atualizar", "Обновить", "Yenile", "Aktualisieren"],
  Readfailedretrying: ["Read failed, retrying", "读取失败，稍後重试", "讀取失敗，稍後重試", "읽기 실패. 재시도 중", "読み込み失敗。再試行中", "Error de lectura. Reintentando", "Échec de lecture. Nouvel essai", "Erro de leitura. Tentando novamente", "Ошибка чтения. Повтор", "Okunamadı. Yeniden deneniyor", "Lesefehler. Neuer Versuch"],
  Disconnecteddatamaybestale: ["Disconnected, data may be stale", "连线中断，资料可能已过期", "連線中斷，資料可能已過期", "연결 끊김. 오래된 데이터", "切断。古い可能性あり", "Desconectado. Datos antiguos", "Déconnecté. Données anciennes", "Desconectado. Dados antigos", "Нет связи. Данные устарели", "Bağlantı yok. Eski veri", "Getrennt. Daten evtl. veraltet"],
  Switching: ["Switching…", "切换中…", "切換中…", "전환 중…", "切替中…", "Cambiando…", "Changement…", "Alterando…", "Переключение…", "Geçiş…", "Wechsel…"],
  Onlyworkspaceopened: ["Only workspace opened", "仅开启工作区", "僅開啟工作區", "작업 공간만 열림", "ワークスペースのみ開きました", "Solo se abrió el espacio", "Seul l’espace est ouvert", "Apenas o espaço foi aberto", "Открыта только рабочая область", "Yalnızca çalışma alanı açıldı", "Nur Arbeitsbereich geöffnet"],
  Usingconversation: ["Using conversation", "改用对话", "改用對話", "대화로 이동", "会話に移動", "Usando el chat", "Ouverture du chat", "Usando conversa", "Переход в чат", "Sohbete geçiliyor", "Zum Chat"],
  SentRetryifneeded: ["Sent. Retry if needed", "已送出，若没开启请重试", "已送出，若沒開啟請重試", "전송됨. 열리지 않으면 재시도", "送信済み。開かない場合は再試行", "Enviado. Si no abre, reintenta", "Envoyé. Réessayez si nécessaire", "Enviado. Se não abrir, tente novamente", "Отправлено. Если не открылось, повторите", "Gönderildi. Açılmazsa tekrar deneyin", "Gesendet. Bei Bedarf erneut versuchen"],
  Attachments: ["Attachments", "附件", "附件", "첨부", "添付", "Adjuntos", "Pièces jointes", "Anexos", "Вложения", "Ekler", "Anhänge"],
  Tasks: ["Tasks", "工作", "工作", "작업", "タスク", "Tareas", "Tâches", "Tarefas", "Задачи", "Görevler", "Aufgaben"]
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
