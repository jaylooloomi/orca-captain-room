const strings = {
  'zh-Hant':
    '老闆 產品 工程 行銷 影音|開賣時間 結帳流程 海報配色 預告剪輯|夏季新品|搜尋|船長室|首頁 工作區 人員 雲端|等我回覆|進行中|週五開放預購，請安排四個部門同步準備。|已分派四項工作。兩個決定需要你確認。|海報使用深藍搭配沙金嗎？|週五上午十點開賣嗎？|再問些什麼吧…|返回|確認|調整|就緒',
}
Object.assign(strings, {
  en: 'Owner Product Engineering Marketing Video|Launch Checkout Palette Trailer|Summer|Search|CaptainRoom|Home Workspaces People Cloud|Needs me|Working|Prepare all four teams for Friday preorders.|Four tasks assigned. Two decisions for you.|Navy and gold for the poster?|Launch Friday at 10 am?|Ask anything…|Back|Approve|Revise|Ready',
  ru: 'Директор Продукт Разработка Маркетинг Видео|Запуск Оплата Палитра Ролик|Лето|Поиск|Рубка|Главная Проекты Люди Облако|Ждут меня|В работе|Подготовьте четыре отдела к предзаказам в пятницу.|Четыре задачи распределены. Нужны два решения.|Синий и золотой для афиши?|Открыть в пятницу в 10 утра?|Задать вопрос…|Назад|Одобрить|Изменить|Готово',
  zh: '老板 产品 工程 营销 影音|开卖时间 结账流程 海报配色 预告剪辑|夏季新品|搜索|船长室|首页 项目 人员 云端|等我回复|进行中|周五开放预购，请安排四个部门同步准备。|已分派四项工作。两个决定需要你确认。|海报使用深蓝搭配沙金吗？|周五上午十点开卖吗？|再问些什么吧…|返回|确认|调整|就绪',
  ja: '責任者 製品 開発 販促 映像|発売日 決済 配色 予告編|夏の新作|検索|船長室|ホーム 作業場 メンバー クラウド|返信待ち|進行中|金曜の予約開始に向けて全部署に準備を依頼して。|4件を割り当てました。2件の確認をお願いします。|ポスターは紺と金にしますか？|金曜の午前10時に開始しますか？|質問する…|戻る|承認|修正|準備完了',
  ko: '대표 제품 개발 마케팅 영상|출시 결제 색상 예고편|여름|검색|선장실|홈 작업공간 팀 클라우드|답변 대기|진행 중|금요일 예약 판매를 위해 네 부서에 준비를 요청해 줘.|작업 네 개를 배정했습니다. 두 가지 결정이 필요합니다.|포스터는 남색과 금색으로 할까요?|금요일 오전 10시에 시작할까요?|질문하기…|뒤로|승인|수정|준비',
  es: 'Dirección Producto Ingeniería Marketing Vídeo|Estreno Pago Colores Avance|Verano|Buscar|Puente|Inicio Proyectos Equipo Nube|Pendiente|En curso|Prepara los cuatro equipos para las reservas del viernes.|Cuatro tareas asignadas. Faltan dos decisiones.|¿Azul y dorado para el cartel?|¿Abrimos el viernes a las 10?|Pregunta…|Volver|Aprobar|Cambiar|Listo',
  fr: 'Direction Produit Technique Marketing Vidéo|Lancement Paiement Palette Bande-annonce|Été|Rechercher|Passerelle|Accueil Projets Équipe Cloud|À traiter|En cours|Prépare les quatre équipes pour les réservations de vendredi.|Quatre tâches attribuées. Deux décisions à prendre.|Bleu et or pour l’affiche ?|Ouverture vendredi à 10 h ?|Une question…|Retour|Valider|Modifier|Prêt',
  pt: 'Direção Produto Engenharia Marketing Vídeo|Estreia Pagamento Cores Trailer|Verão|Buscar|Ponte|Início Projetos Equipe Nuvem|Aguardando|Em curso|Prepare as quatro equipes para as reservas de sexta.|Quatro tarefas atribuídas. Faltam duas decisões.|Azul e dourado no cartaz?|Abrir sexta às 10h?|Pergunte…|Voltar|Aprovar|Ajustar|Pronto',
  tr: 'Yönetici Ürün Yazılım Pazarlama Video|Açılış Ödeme Renk Fragman|Yaz|Ara|Köprü|Giriş Projeler Ekip Bulut|Yanıt bekliyor|Sürüyor|Cuma ön siparişleri için dört ekibi hazırla.|Dört görev atandı. İki karar gerekiyor.|Afişte lacivert ve altın mı?|Cuma saat 10’da açalım mı?|Soru sor…|Geri|Onayla|Düzenle|Hazır',
  de: 'Leitung Produkt Technik Marketing Video|Start Kasse Farben Trailer|Sommer|Suche|Brücke|Start Projekte Team Cloud|Antwort nötig|In Arbeit|Bereite vier Teams auf den Vorverkauf am Freitag vor.|Vier Aufgaben verteilt. Zwei Entscheidungen stehen aus.|Blau und Gold fürs Plakat?|Freitag um 10 Uhr starten?|Frage stellen…|Zurück|Freigeben|Ändern|Bereit',
})
const chromeText = {
  'zh-Hant': '連接器 聊天 人員 檔案|等你|主聊天|日誌|自動',
  zh: '连接器 聊天 人员 文件|等你|主聊天|日志|自动',
  en: 'Connectors Chat People Files|Needs you|Main chat|Logs|Auto',
  ru: 'Связи Чат Люди Файлы|Ждут вас|Основной чат|Журнал|Авто',
  de: 'Dienste Chat Team Dateien|Offen|Hauptchat|Protokoll|Auto',
  ja: '接続 チャット メンバー ファイル|返信待ち|メイン|ログ|自動',
  ko: '연결 채팅 팀 파일|대기|기본 채팅|로그|자동',
  es: 'Conexiones Chat Equipo Archivos|Pendiente|Chat principal|Registro|Auto',
  fr: 'Connexions Chat Équipe Fichiers|À traiter|Chat principal|Journal|Auto',
  pt: 'Conexões Chat Equipe Arquivos|Pendente|Chat principal|Registro|Auto',
  tr: 'Bağlantı Sohbet Ekip Dosya|Bekliyor|Ana sohbet|Günlük|Oto',
}

const sendLabel = { en:'Send', zh:'发送', 'zh-Hant':'送出', ja:'送信', ko:'보내기', ru:'Отправить', fr:'Envoyer', es:'Enviar', pt:'Enviar', de:'Senden', tr:'Gönder' }
