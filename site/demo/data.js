const strings = {
  'zh-Hant':
    '老闆 產品 設計 工程 驗收 行銷 影音|預購規格 海報配色 結帳流程 手機測試 開賣時間 預告剪輯|夏季新品|搜尋|船長室|首頁 工作區 人員 雲端|等我回覆|進行中|週五開放預購，請安排六個部門同步準備。|已分派六項工作。兩個決定需要你確認。|海報使用深藍搭配沙金嗎？|週五上午十點開賣嗎？|再問些什麼吧…|返回|確認|調整|就緒',
}
Object.assign(strings, {
  en: 'Owner Product Design Engineering QA Marketing Video|Preorders Palette Checkout Mobile Launch Trailer|Summer|Search|CaptainRoom|Home Workspaces People Cloud|Needs me|Working|Prepare all six teams for Friday preorders.|Six tasks assigned. Two decisions for you.|Navy and gold for the poster?|Launch Friday at 10 am?|Ask anything…|Back|Approve|Revise|Ready',
  ru: 'Директор Продукт Дизайн Разработка Проверка Маркетинг Видео|Предзаказы Палитра Оплата Смартфон Запуск Ролик|Лето|Поиск|Рубка|Главная Проекты Люди Облако|Ждут меня|В работе|Подготовьте шесть отделов к предзаказам в пятницу.|Шесть задач распределены. Нужны два решения.|Синий и золотой для афиши?|Открыть в пятницу в 10 утра?|Задать вопрос…|Назад|Одобрить|Изменить|Готово',
  zh: '老板 产品 设计 工程 验收 营销 影音|预购规格 海报配色 结账流程 手机测试 开卖时间 预告剪辑|夏季新品|搜索|船长室|首页 项目 人员 云端|等我回复|进行中|周五开放预购，请安排六个部门同步准备。|已分派六项工作。两个决定需要你确认。|海报使用深蓝搭配沙金吗？|周五上午十点开卖吗？|再问些什么吧…|返回|确认|调整|就绪',
  ja: '責任者 製品 デザイン 開発 検証 販促 映像|予約仕様 配色 決済 端末テスト 発売日 予告編|夏の新作|検索|船長室|ホーム 作業場 メンバー クラウド|返信待ち|進行中|金曜の予約開始に向けて全部署に準備を依頼して。|6件を割り当てました。2件の確認をお願いします。|ポスターは紺と金にしますか？|金曜の午前10時に開始しますか？|質問する…|戻る|承認|修正|準備完了',
  ko: '대표 제품 디자인 개발 검수 마케팅 영상|예약 색상 결제 모바일 출시 예고편|여름|검색|선장실|홈 작업공간 팀 클라우드|답변 대기|진행 중|금요일 예약 판매를 위해 여섯 부서에 준비를 요청해 줘.|작업 여섯 개를 배정했습니다. 두 가지 결정이 필요합니다.|포스터는 남색과 금색으로 할까요?|금요일 오전 10시에 시작할까요?|질문하기…|뒤로|승인|수정|준비',
  es: 'Dirección Producto Diseño Ingeniería Calidad Marketing Vídeo|Reservas Colores Pago Móvil Estreno Avance|Verano|Buscar|Puente|Inicio Proyectos Equipo Nube|Pendiente|En curso|Prepara los seis equipos para las reservas del viernes.|Seis tareas asignadas. Faltan dos decisiones.|¿Azul y dorado para el cartel?|¿Abrimos el viernes a las 10?|Pregunta…|Volver|Aprobar|Cambiar|Listo',
  fr: 'Direction Produit Design Technique Qualité Marketing Vidéo|Réservations Palette Paiement Mobile Lancement Bande-annonce|Été|Rechercher|Passerelle|Accueil Projets Équipe Cloud|À traiter|En cours|Prépare les six équipes pour les réservations de vendredi.|Six tâches attribuées. Deux décisions à prendre.|Bleu et or pour l’affiche ?|Ouverture vendredi à 10 h ?|Une question…|Retour|Valider|Modifier|Prêt',
  pt: 'Direção Produto Design Engenharia Qualidade Marketing Vídeo|Reservas Cores Pagamento Celular Estreia Trailer|Verão|Buscar|Ponte|Início Projetos Equipe Nuvem|Aguardando|Em curso|Prepare as seis equipes para as reservas de sexta.|Seis tarefas atribuídas. Faltam duas decisões.|Azul e dourado no cartaz?|Abrir sexta às 10h?|Pergunte…|Voltar|Aprovar|Ajustar|Pronto',
  tr: 'Yönetici Ürün Tasarım Yazılım Kalite Pazarlama Video|Rezervasyon Renk Ödeme Mobil Açılış Fragman|Yaz|Ara|Köprü|Giriş Projeler Ekip Bulut|Yanıt bekliyor|Sürüyor|Cuma ön siparişleri için altı ekibi hazırla.|Altı görev atandı. İki karar gerekiyor.|Afişte lacivert ve altın mı?|Cuma saat 10’da açalım mı?|Soru sor…|Geri|Onayla|Düzenle|Hazır',
  de: 'Leitung Produkt Design Technik Prüfung Marketing Video|Vorverkauf Farben Kasse Mobil Start Trailer|Sommer|Suche|Brücke|Start Projekte Team Cloud|Antwort nötig|In Arbeit|Bereite sechs Teams auf den Vorverkauf am Freitag vor.|Sechs Aufgaben verteilt. Zwei Entscheidungen stehen aus.|Blau und Gold fürs Plakat?|Freitag um 10 Uhr starten?|Frage stellen…|Zurück|Freigeben|Ändern|Bereit',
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
