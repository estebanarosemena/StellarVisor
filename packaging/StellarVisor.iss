; StellarVisor installer (Inno Setup 6.7 or later), built the same way as StellarHub's. packaging/build-installer.ps1
; draws the artwork (tools/make_installer_assets.py) and calls:
;   ISCC.exe /DAppVersion=1.14.0 /DAppExeSrc=<full path of stellarvisor.exe> packaging\StellarVisor.iss
; (AppExeSrc: an absolute path, or one relative to this folder; in CI it is src-tauri\target\release\stellarvisor.exe)
;
; What it does, and nothing else: copies stellarvisor.exe (the whole app: Tauri embeds the interface in it), the
; LICENSE and the file-type icons to the user's own programs folder (%LOCALAPPDATA%\Programs, no administrator rights,
; no Windows prompt) or, if the user picks "for all users", to Program Files; adds a Start menu shortcut, downloads and
; installs the WebView2 runtime from Microsoft only if Windows lacks it, applies the choices made on the options page
; (desktop shortcut, opening files with StellarVisor, opening it at the end) and registers a normal uninstaller.
;
; File types ("Open these files with StellarVisor"), under HKCU\Software\Classes, or HKLM\Software\Classes for an
; all-users install: one ProgID per kind (StellarVisor.Markdown, ...) with its icon from {app}\icons; every extension
; lists it under OpenWithProgids, so StellarVisor shows in "Open with". The kinds of src-tauri/tauri.conf.json also
; become the extension's default, but only where nothing else is: an existing default is never overwritten. Word, PDF,
; ZIP, fonts and images are only added to "Open with", so they keep their usual apps. Uninstalling (or installing again
; with the option off) removes all of it; Explorer is told each time (ChangesAssociations).
;
; /ALLUSERS and /CURRENTUSER choose the mode from the command line (silent installs default to the current user); an
; existing all-users install is upgraded in place whichever is given (UsePreviousPrivileges).
; The wizard follows the Windows display language (English, Spanish, Portuguese, Italian, French, Chinese, Japanese or
; Russian); /LANG=spanish (english, portuguese, italian, french, chinesesimplified, japanese, russian) forces one.
; Silent installs keep the previous choices, or use the defaults on a first install (StellarVisor is not opened at the
; end). They can also set the options:
;   /OPTIONS=desktop,files,run   (the ones listed are turned on, the rest off)

#ifndef AppVersion
  #error Pass the version: ISCC /DAppVersion=x.y.z /DAppExeSrc=<path of stellarvisor.exe> StellarVisor.iss
#endif
#ifndef AppExeSrc
  #error Pass the program: ISCC /DAppExeSrc=<path of stellarvisor.exe> /DAppVersion=x.y.z StellarVisor.iss
#endif

#define AppName "StellarVisor"
#define AppExe "stellarvisor.exe"
#define AppUrl "https://github.com/estebanarosemena/StellarVisor"
; the app's identifier (src-tauri/tauri.conf.json): its shortcuts' AppUserModelID and the folder of its data
#define AppId "com.estebanarosemena.stellarvisor"
#define A "..\build\installer-assets\"

[Setup]
; never change AppId: Windows uses it to recognize upgrades and the uninstaller
AppId={{81BB5647-76D2-4FC8-A53A-9535CEA9F03E}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Esteban Arosemena
AppPublisherURL={#AppUrl}
AppSupportURL={#AppUrl}/issues
AppUpdatesURL={#AppUrl}/releases
AppCopyright=Copyright (C) Esteban Arosemena. GNU GPL v3.
AppComments=A very light reader and editor for your files.

DefaultDirName={autopf}\{#AppName}
DisableProgramGroupPage=yes
DisableDirPage=auto
; the options page is the last step: its button says Install (see CurPageChanged)
DisableReadyPage=yes
DisableWelcomePage=no
; no language dialog: the wizard always follows the Windows display language
ShowLanguageDialog=no
LanguageDetectionMethod=uilanguage
UsePreviousLanguage=no
; per-user by default (no administrator rights, no UAC, installs into %LOCALAPPDATA%\Programs): the setup offers
; "Install for me only (recommended)" or "for all users", and /ALLUSERS or /CURRENTUSER decide silently. An install
; that already exists keeps its mode, so an all-users install upgrades in place.
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog commandline
UsePreviousPrivileges=yes
UsedUserAreasWarning=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
; WebView2 needs Windows 10 1809 or later
MinVersion=10.0.17763

; dark "polar" style on the Stellar deep-space navy, title bar included, no divider lines
WizardStyle=modern dark polar hidebevels includetitlebar
WizardBackColor=#0A1122
WizardBackImageFile={#A}wizard-back-596.png,{#A}wizard-back-796.png,{#A}wizard-back-994.png,{#A}wizard-back-1272.png,{#A}wizard-back-1630.png
WizardImageFile={#A}wizard-202.png,{#A}wizard-269.png,{#A}wizard-336.png,{#A}wizard-403.png,{#A}wizard-534.png
WizardSmallImageFile={#A}wizard-small-58.png,{#A}wizard-small-77.png,{#A}wizard-small-97.png,{#A}wizard-small-116.png,{#A}wizard-small-159.png
SetupIconFile={#A}StellarVisor.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
; Inno names the uninstaller unins000.exe; keep it out of sight in its own folder (it is used from Settings > Apps)
UninstallFilesDir={app}\uninstall
; file types are registered or removed: Explorer refreshes its icons and "Open with" at the end (also on uninstall)
ChangesAssociations=yes

OutputDir=..\dist
OutputBaseFilename=StellarVisor_{#AppVersion}_x64-setup
Compression=lzma2/ultra64
SolidCompression=yes
LZMAUseSeparateProcess=yes

; StellarVisor has no "quit" command line: a running copy is closed through the Restart Manager, which lists it on the
; Preparing to Install page and asks before closing it (silent installs close it themselves). The uninstaller closes
; it too (CloseRunningApp).
CloseApplications=yes
RestartApplications=no
SetupLogging=yes

VersionInfoVersion={#AppVersion}
VersionInfoCompany=Esteban Arosemena
VersionInfoDescription={#AppName} Setup
VersionInfoProductName={#AppName}
VersionInfoProductVersion={#AppVersion}
VersionInfoCopyright=Copyright (C) Esteban Arosemena

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "portuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"
Name: "italian"; MessagesFile: "compiler:Languages\Italian.isl"
Name: "french"; MessagesFile: "compiler:Languages\French.isl"
; unofficial translation from the Inno Setup project (jrsoftware/issrc, tag is-6_7_3), unchanged (as in StellarHub)
Name: "chinesesimplified"; MessagesFile: "languages\ChineseSimplified.isl"
Name: "japanese"; MessagesFile: "compiler:Languages\Japanese.isl"
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"

[Messages]
; no boilerplate about the buttons on the welcome and finish pages
ClickNext=
ClickFinish=
english.WelcomeLabel1=Welcome to StellarVisor
english.WelcomeLabel2=This will install [name/ver] on your PC.%n%nMarkdown on a real sheet, code in colour, JSON as a tree, CSV as a table, PDF, Word, books, emails, images and more: your files, in one calm and fast window.
english.FinishedHeadingLabel=StellarVisor is ready
english.FinishedLabelNoIcons=StellarVisor is installed.
english.FinishedLabel=StellarVisor is installed. You can open it any time from the Start menu, or open a file with it.
spanish.WelcomeLabel1=Te damos la bienvenida a StellarVisor
spanish.WelcomeLabel2=Se instalará [name/ver] en tu PC.%n%nMarkdown en una hoja de verdad, código a color, JSON como árbol, CSV como tabla, PDF, Word, libros, correos, imágenes y más: tus archivos, en una ventana tranquila y rápida.
spanish.FinishedHeadingLabel=StellarVisor está listo
spanish.FinishedLabelNoIcons=StellarVisor ya está instalado.
spanish.FinishedLabel=StellarVisor ya está instalado. Puedes abrirlo cuando quieras desde el menú Inicio o abrir un archivo con él.
portuguese.WelcomeLabel1=Boas-vindas ao StellarVisor
portuguese.WelcomeLabel2=O [name/ver] será instalado no seu PC.%n%nMarkdown em uma folha de verdade, código colorido, JSON como árvore, CSV como tabela, PDF, Word, livros, e-mails, imagens e mais: seus arquivos em uma janela tranquila e rápida.
portuguese.FinishedHeadingLabel=O StellarVisor está pronto
portuguese.FinishedLabelNoIcons=O StellarVisor foi instalado.
portuguese.FinishedLabel=O StellarVisor foi instalado. Você pode abri-lo quando quiser pelo menu Iniciar ou abrir um arquivo com ele.
italian.WelcomeLabel1=Benvenuto in StellarVisor
italian.WelcomeLabel2=Verrà installato [name/ver] sul tuo PC.%n%nMarkdown su un vero foglio, codice a colori, JSON come albero, CSV come tabella, PDF, Word, libri, email, immagini e altro: i tuoi file, in una finestra calma e veloce.
italian.FinishedHeadingLabel=StellarVisor è pronto
italian.FinishedLabelNoIcons=StellarVisor è installato.
italian.FinishedLabel=StellarVisor è installato. Puoi aprirlo in qualsiasi momento dal menu Start o aprire un file con StellarVisor.
french.WelcomeLabel1=Bienvenue dans StellarVisor
french.WelcomeLabel2=[name/ver] va être installé sur votre PC.%n%nDu Markdown sur une vraie feuille, du code en couleurs, le JSON en arbre, le CSV en tableau, PDF, Word, livres, e-mails, images et plus : vos fichiers, dans une fenêtre calme et rapide.
french.FinishedHeadingLabel=StellarVisor est prêt
french.FinishedLabelNoIcons=StellarVisor est installé.
french.FinishedLabel=StellarVisor est installé. Vous pouvez l'ouvrir à tout moment depuis le menu Démarrer, ou y ouvrir un fichier.
chinesesimplified.WelcomeLabel1=欢迎使用 StellarVisor
chinesesimplified.WelcomeLabel2=即将在您的电脑上安装 [name/ver]。%n%n在真正的纸页上阅读 Markdown，彩色显示代码，以树状查看 JSON，以表格查看 CSV，还有 PDF、Word、电子书、邮件、图片等：您的文件，尽在一个安静而快速的窗口中。
chinesesimplified.FinishedHeadingLabel=StellarVisor 已准备就绪
chinesesimplified.FinishedLabelNoIcons=StellarVisor 已安装完成。
chinesesimplified.FinishedLabel=StellarVisor 已安装完成。您可以随时从“开始”菜单打开它，或用它打开文件。
japanese.WelcomeLabel1=StellarVisor へようこそ
japanese.WelcomeLabel2=お使いの PC に [name/ver] をインストールします。%n%n本物の用紙のような Markdown、色付きのコード、ツリー表示の JSON、表形式の CSV、PDF、Word、電子書籍、メール、画像など: あなたのファイルを、静かで高速なウィンドウで。
japanese.FinishedHeadingLabel=StellarVisor の準備ができました
japanese.FinishedLabelNoIcons=StellarVisor がインストールされました。
japanese.FinishedLabel=StellarVisor がインストールされました。スタート メニューからいつでも開けるほか、ファイルを StellarVisor で開くこともできます。
russian.WelcomeLabel1=Добро пожаловать в StellarVisor
russian.WelcomeLabel2=Программа установит [name/ver] на ваш компьютер.%n%nMarkdown на настоящем листе, цветной код, JSON в виде дерева, CSV в виде таблицы, PDF, Word, книги, письма, изображения и многое другое — ваши файлы в спокойном и быстром окне.
russian.FinishedHeadingLabel=StellarVisor готов к работе
russian.FinishedLabelNoIcons=StellarVisor установлен.
russian.FinishedLabel=StellarVisor установлен. Открыть его можно в любой момент из меню «Пуск», а также открыть в нём любой файл.

[CustomMessages]
english.AppTagline=A very light reader and editor for your files
english.InfoInstalls=Installs StellarVisor. If Windows does not have the Microsoft Edge WebView2 Runtime yet, it is downloaded from Microsoft and installed too.
english.InfoRequires=Requires Windows 10 (version 1809) or later, 64-bit.
english.InfoFree=Free and open source under the GNU GPL v3. No ads, no account.
english.LinkGitHub=StellarVisor on GitHub
english.OptionsTitle=Choose your options
english.OptionsDesc=A few choices before StellarVisor is installed.
english.OptDesktop=Add a shortcut to the desktop
english.OptFiles=Open these files with StellarVisor
english.OptFilesHint=Markdown, text, JSON, YAML, CSV, logs, books, emails, SQLite and 3D models open with it when no other app does, and it is offered under "Open with" for them and for PDF, Word, ZIP, fonts and images. Apps you already chose stay as they are.
english.OptRun=Open StellarVisor when the installation finishes
english.RunWebView=Installing the Microsoft Edge WebView2 Runtime...
english.UninstRemoveData=Also remove your StellarVisor settings?%n%nChoose No to keep them for a future installation.
english.TypeMarkdown=Markdown document
english.TypeText=Text document
english.TypeLog=Log file
english.TypeJson=JSON data
english.TypeYaml=YAML data
english.TypeToml=TOML data
english.TypeTable=Table (CSV)
english.TypeBook=E-book
english.TypeMail=Email message
english.TypeDatabase=SQLite database
english.TypeModel=3D model
english.TypeWord=Word document
english.TypePdf=PDF document
english.TypeZip=ZIP archive
english.TypeFont=Font
english.TypeImage=Image

spanish.AppTagline=Un lector y editor muy ligero para tus archivos
spanish.InfoInstalls=Instala StellarVisor. Si Windows aún no tiene Microsoft Edge WebView2 Runtime, también lo descarga de Microsoft y lo instala.
spanish.InfoRequires=Requiere Windows 10 (versión 1809) o posterior, de 64 bits.
spanish.InfoFree=Gratis y de código abierto, con licencia GNU GPL v3. Sin anuncios ni cuentas.
spanish.LinkGitHub=StellarVisor en GitHub
spanish.OptionsTitle=Elige tus opciones
spanish.OptionsDesc=Unas pocas decisiones antes de instalar StellarVisor.
spanish.OptDesktop=Crear un acceso directo en el escritorio
spanish.OptFiles=Abrir estos archivos con StellarVisor
spanish.OptFilesHint=Markdown, texto, JSON, YAML, CSV, registros, libros, correos, SQLite y modelos 3D se abren con él cuando ninguna otra aplicación lo hace, y aparece en «Abrir con» para ellos y para PDF, Word, ZIP, fuentes e imágenes. Las aplicaciones que ya elegiste no cambian.
spanish.OptRun=Abrir StellarVisor al terminar la instalación
spanish.RunWebView=Instalando Microsoft Edge WebView2 Runtime...
spanish.UninstRemoveData=¿Eliminar también tu configuración de StellarVisor?%n%nElige No para conservarla para una futura instalación.
spanish.TypeMarkdown=Documento Markdown
spanish.TypeText=Documento de texto
spanish.TypeLog=Archivo de registro
spanish.TypeJson=Datos JSON
spanish.TypeYaml=Datos YAML
spanish.TypeToml=Datos TOML
spanish.TypeTable=Tabla (CSV)
spanish.TypeBook=Libro electrónico
spanish.TypeMail=Mensaje de correo
spanish.TypeDatabase=Base de datos SQLite
spanish.TypeModel=Modelo 3D
spanish.TypeWord=Documento de Word
spanish.TypePdf=Documento PDF
spanish.TypeZip=Archivo ZIP
spanish.TypeFont=Fuente
spanish.TypeImage=Imagen

portuguese.AppTagline=Um leitor e editor muito leve para os seus arquivos
portuguese.InfoInstalls=Instala o StellarVisor. Se o Windows ainda não tiver o Microsoft Edge WebView2 Runtime, ele também é baixado da Microsoft e instalado.
portuguese.InfoRequires=Requer o Windows 10 (versão 1809) ou posterior, de 64 bits.
portuguese.InfoFree=Gratuito e de código aberto, sob a licença GNU GPL v3. Sem anúncios e sem conta.
portuguese.LinkGitHub=StellarVisor no GitHub
portuguese.OptionsTitle=Escolha suas opções
portuguese.OptionsDesc=Algumas escolhas antes de instalar o StellarVisor.
portuguese.OptDesktop=Criar um atalho na área de trabalho
portuguese.OptFiles=Abrir estes arquivos com o StellarVisor
portuguese.OptFilesHint=Markdown, texto, JSON, YAML, CSV, logs, livros, e-mails, SQLite e modelos 3D abrem com ele quando nenhum outro aplicativo os abre, e ele aparece em "Abrir com" para esses e para PDF, Word, ZIP, fontes e imagens. Os aplicativos que você já escolheu continuam iguais.
portuguese.OptRun=Abrir o StellarVisor quando a instalação terminar
portuguese.RunWebView=Instalando o Microsoft Edge WebView2 Runtime...
portuguese.UninstRemoveData=Remover também as suas configurações do StellarVisor?%n%nEscolha Não para mantê-las para uma instalação futura.
portuguese.TypeMarkdown=Documento Markdown
portuguese.TypeText=Documento de texto
portuguese.TypeLog=Arquivo de log
portuguese.TypeJson=Dados JSON
portuguese.TypeYaml=Dados YAML
portuguese.TypeToml=Dados TOML
portuguese.TypeTable=Tabela (CSV)
portuguese.TypeBook=Livro digital
portuguese.TypeMail=Mensagem de e-mail
portuguese.TypeDatabase=Banco de dados SQLite
portuguese.TypeModel=Modelo 3D
portuguese.TypeWord=Documento do Word
portuguese.TypePdf=Documento PDF
portuguese.TypeZip=Arquivo ZIP
portuguese.TypeFont=Fonte
portuguese.TypeImage=Imagem

italian.AppTagline=Un lettore ed editor leggerissimo per i tuoi file
italian.InfoInstalls=Installa StellarVisor. Se Windows non ha ancora Microsoft Edge WebView2 Runtime, viene scaricato da Microsoft e installato.
italian.InfoRequires=Richiede Windows 10 (versione 1809) o successivo, a 64 bit.
italian.InfoFree=Gratuito e open source, con licenza GNU GPL v3. Niente pubblicità, nessun account.
italian.LinkGitHub=StellarVisor su GitHub
italian.OptionsTitle=Scegli le tue opzioni
italian.OptionsDesc=Qualche scelta prima di installare StellarVisor.
italian.OptDesktop=Crea un collegamento sul desktop
italian.OptFiles=Apri questi file con StellarVisor
italian.OptFilesHint=Markdown, testo, JSON, YAML, CSV, log, libri, email, SQLite e modelli 3D si aprono con StellarVisor quando nessun'altra app lo fa, e compare in "Apri con" per questi e per PDF, Word, ZIP, font e immagini. Le app che hai già scelto restano come sono.
italian.OptRun=Apri StellarVisor al termine dell'installazione
italian.RunWebView=Installazione di Microsoft Edge WebView2 Runtime...
italian.UninstRemoveData=Vuoi rimuovere anche le impostazioni di StellarVisor?%n%nScegli No per conservarle per una futura installazione.
italian.TypeMarkdown=Documento Markdown
italian.TypeText=Documento di testo
italian.TypeLog=File di log
italian.TypeJson=Dati JSON
italian.TypeYaml=Dati YAML
italian.TypeToml=Dati TOML
italian.TypeTable=Tabella (CSV)
italian.TypeBook=Libro elettronico
italian.TypeMail=Messaggio email
italian.TypeDatabase=Database SQLite
italian.TypeModel=Modello 3D
italian.TypeWord=Documento di Word
italian.TypePdf=Documento PDF
italian.TypeZip=Archivio ZIP
italian.TypeFont=Font
italian.TypeImage=Immagine

french.AppTagline=Un lecteur et éditeur très léger pour vos fichiers
french.InfoInstalls=Installe StellarVisor. Si Windows n'a pas encore Microsoft Edge WebView2 Runtime, il est aussi téléchargé depuis Microsoft et installé.
french.InfoRequires=Nécessite Windows 10 (version 1809) ou ultérieur, 64 bits.
french.InfoFree=Gratuit et open source, sous licence GNU GPL v3. Sans publicité, sans compte.
french.LinkGitHub=StellarVisor sur GitHub
french.OptionsTitle=Choisissez vos options
french.OptionsDesc=Quelques choix avant d'installer StellarVisor.
french.OptDesktop=Créer un raccourci sur le bureau
french.OptFiles=Ouvrir ces fichiers avec StellarVisor
french.OptFilesHint=Markdown, texte, JSON, YAML, CSV, journaux, livres, e-mails, SQLite et modèles 3D s'ouvrent avec StellarVisor quand aucune autre application ne le fait, et il est proposé dans « Ouvrir avec » pour ceux-ci et pour PDF, Word, ZIP, polices et images. Les applications que vous avez déjà choisies ne changent pas.
french.OptRun=Ouvrir StellarVisor à la fin de l'installation
french.RunWebView=Installation de Microsoft Edge WebView2 Runtime...
french.UninstRemoveData=Supprimer également vos paramètres StellarVisor ?%n%nChoisissez Non pour les conserver en vue d'une future installation.
french.TypeMarkdown=Document Markdown
french.TypeText=Document texte
french.TypeLog=Fichier journal
french.TypeJson=Données JSON
french.TypeYaml=Données YAML
french.TypeToml=Données TOML
french.TypeTable=Tableau (CSV)
french.TypeBook=Livre numérique
french.TypeMail=Message électronique
french.TypeDatabase=Base de données SQLite
french.TypeModel=Modèle 3D
french.TypeWord=Document Word
french.TypePdf=Document PDF
french.TypeZip=Archive ZIP
french.TypeFont=Police
french.TypeImage=Image

chinesesimplified.AppTagline=一款非常轻巧的文件阅读器和编辑器
chinesesimplified.InfoInstalls=安装 StellarVisor。如果 Windows 尚未安装 Microsoft Edge WebView2 Runtime，也会从 Microsoft 下载并安装。
chinesesimplified.InfoRequires=需要 64 位 Windows 10（版本 1809）或更高版本。
chinesesimplified.InfoFree=免费开源，采用 GNU GPL v3 许可证。无广告，无需账户。
chinesesimplified.LinkGitHub=GitHub 上的 StellarVisor
chinesesimplified.OptionsTitle=选择您的选项
chinesesimplified.OptionsDesc=安装 StellarVisor 之前的几个选择。
chinesesimplified.OptDesktop=创建桌面快捷方式
chinesesimplified.OptFiles=使用 StellarVisor 打开这些文件
chinesesimplified.OptFilesHint=没有其他应用打开的 Markdown、文本、JSON、YAML、CSV、日志、电子书、邮件、SQLite 和 3D 模型将由它打开；它还会出现在这些文件以及 PDF、Word、ZIP、字体和图片的“打开方式”中。您已选择的应用保持不变。
chinesesimplified.OptRun=安装完成后打开 StellarVisor
chinesesimplified.RunWebView=正在安装 Microsoft Edge WebView2 Runtime...
chinesesimplified.UninstRemoveData=是否同时删除 StellarVisor 的设置？%n%n选择“否”可将其保留，供以后安装时使用。
chinesesimplified.TypeMarkdown=Markdown 文档
chinesesimplified.TypeText=文本文档
chinesesimplified.TypeLog=日志文件
chinesesimplified.TypeJson=JSON 数据
chinesesimplified.TypeYaml=YAML 数据
chinesesimplified.TypeToml=TOML 数据
chinesesimplified.TypeTable=表格 (CSV)
chinesesimplified.TypeBook=电子书
chinesesimplified.TypeMail=电子邮件
chinesesimplified.TypeDatabase=SQLite 数据库
chinesesimplified.TypeModel=3D 模型
chinesesimplified.TypeWord=Word 文档
chinesesimplified.TypePdf=PDF 文档
chinesesimplified.TypeZip=ZIP 压缩文件
chinesesimplified.TypeFont=字体
chinesesimplified.TypeImage=图片

japanese.AppTagline=ファイルのためのとても軽いリーダー兼エディター
japanese.InfoInstalls=StellarVisor をインストールします。Windows に Microsoft Edge WebView2 Runtime がまだない場合は、Microsoft からダウンロードしてインストールします。
japanese.InfoRequires=Windows 10 (バージョン 1809) 以降の 64 ビット版が必要です。
japanese.InfoFree=GNU GPL v3 ライセンスの無料のオープンソース ソフトウェアです。広告もアカウントもありません。
japanese.LinkGitHub=GitHub の StellarVisor
japanese.OptionsTitle=オプションの選択
japanese.OptionsDesc=StellarVisor をインストールする前に、いくつか選んでください。
japanese.OptDesktop=デスクトップにショートカットを作成する
japanese.OptFiles=これらのファイルを StellarVisor で開く
japanese.OptFilesHint=Markdown、テキスト、JSON、YAML、CSV、ログ、電子書籍、メール、SQLite、3D モデルは、ほかに開くアプリがない場合に StellarVisor で開きます。これらと PDF、Word、ZIP、フォント、画像の「プログラムから開く」にも表示されます。すでに選んだアプリはそのままです。
japanese.OptRun=インストールの完了後に StellarVisor を開く
japanese.RunWebView=Microsoft Edge WebView2 Runtime をインストールしています...
japanese.UninstRemoveData=StellarVisor の設定も削除しますか?%n%n今後のインストールのために残す場合は「いいえ」を選んでください。
japanese.TypeMarkdown=Markdown ドキュメント
japanese.TypeText=テキスト ドキュメント
japanese.TypeLog=ログ ファイル
japanese.TypeJson=JSON データ
japanese.TypeYaml=YAML データ
japanese.TypeToml=TOML データ
japanese.TypeTable=表 (CSV)
japanese.TypeBook=電子書籍
japanese.TypeMail=電子メール メッセージ
japanese.TypeDatabase=SQLite データベース
japanese.TypeModel=3D モデル
japanese.TypeWord=Word 文書
japanese.TypePdf=PDF ドキュメント
japanese.TypeZip=ZIP アーカイブ
japanese.TypeFont=フォント
japanese.TypeImage=画像

russian.AppTagline=Очень лёгкая программа для чтения и правки ваших файлов
russian.InfoInstalls=Устанавливает StellarVisor. Если в Windows ещё нет Microsoft Edge WebView2 Runtime, он тоже будет скачан с сайта Microsoft и установлен.
russian.InfoRequires=Требуется 64-разрядная Windows 10 (версия 1809) или новее.
russian.InfoFree=Бесплатная программа с открытым исходным кодом по лицензии GNU GPL v3. Без рекламы и учётных записей.
russian.LinkGitHub=StellarVisor на GitHub
russian.OptionsTitle=Выберите параметры
russian.OptionsDesc=Несколько настроек перед установкой StellarVisor.
russian.OptDesktop=Создать ярлык на рабочем столе
russian.OptFiles=Открывать эти файлы в StellarVisor
russian.OptFilesHint=Markdown, текст, JSON, YAML, CSV, журналы, книги, письма, SQLite и 3D-модели будут открываться в StellarVisor, если для них нет другой программы; он также появится в меню «Открыть с помощью» для них и для PDF, Word, ZIP, шрифтов и изображений. Уже выбранные вами программы не изменятся.
russian.OptRun=Открыть StellarVisor после завершения установки
russian.RunWebView=Установка Microsoft Edge WebView2 Runtime...
russian.UninstRemoveData=Удалить также параметры StellarVisor?%n%nВыберите «Нет», чтобы сохранить их для будущей установки.
russian.TypeMarkdown=Документ Markdown
russian.TypeText=Текстовый документ
russian.TypeLog=Файл журнала
russian.TypeJson=Данные JSON
russian.TypeYaml=Данные YAML
russian.TypeToml=Данные TOML
russian.TypeTable=Таблица (CSV)
russian.TypeBook=Электронная книга
russian.TypeMail=Электронное письмо
russian.TypeDatabase=База данных SQLite
russian.TypeModel=3D-модель
russian.TypeWord=Документ Word
russian.TypePdf=Документ PDF
russian.TypeZip=Архив ZIP
russian.TypeFont=Шрифт
russian.TypeImage=Изображение

[Files]
Source: "{#AppExeSrc}"; DestDir: "{app}"; DestName: "{#AppExe}"; Flags: ignoreversion
Source: "..\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion
; the file-type icons (tools/make_installer_assets.py); the registry points at them only when files open with StellarVisor
Source: "{#A}icons\*.ico"; DestDir: "{app}\icons"; Flags: ignoreversion
; the WebView2 bootstrapper comes straight from Microsoft, and only if Windows does not have the runtime yet
Source: "https://go.microsoft.com/fwlink/p/?LinkId=2124703"; DestDir: "{tmp}"; DestName: "MicrosoftEdgeWebview2Setup.exe"; ExternalSize: 2097152; Flags: external download ignoreversion deleteafterinstall; Check: NeedsWebView2

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"; AppUserModelID: "{#AppId}"; Comment: "{cm:AppTagline}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; AppUserModelID: "{#AppId}"; Comment: "{cm:AppTagline}"; Check: WantDesktopIcon

[Registry]
; ---- file types (see the header). HKA is HKCU\Software\Classes for a per-user install, HKLM for all users.
; "Open with" shows StellarVisor by this name
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}"; ValueType: string; ValueName: "FriendlyAppName"; ValueData: "{#AppName}"; Flags: uninsdeletekey; Check: WantFiles
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#AppExe}"" ""%1"""; Check: WantFiles
#define Kind ""
#define Msg ""
#define Icon ""
#define Claim 0
#define Rest ""
#define Ext ""
#define AllExts ""
#define ProgIds ""
; one extension (the first word of Rest): StellarVisor in its "Open with", in the types the app supports, and its
; default only where it has none (IsUnclaimed)
#sub ExtLines
  #define Ext Pos(" ", Rest) ? Copy(Rest, 1, Pos(" ", Rest) - 1) : Rest
  #expr AllExts = AllExts + " ." + Ext
Root: HKA; Subkey: "Software\Classes\.{#Ext}"; Flags: uninsdeletekeyifempty; Check: WantFiles
Root: HKA; Subkey: "Software\Classes\.{#Ext}\OpenWithProgids"; ValueType: string; ValueName: "StellarVisor.{#Kind}"; ValueData: ""; Flags: uninsdeletevalue uninsdeletekeyifempty; Check: WantFiles
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}\SupportedTypes"; ValueType: string; ValueName: ".{#Ext}"; ValueData: ""; Check: WantFiles
  #if Claim
Root: HKA; Subkey: "Software\Classes\.{#Ext}"; ValueType: string; ValueName: ""; ValueData: "StellarVisor.{#Kind}"; Check: WantFiles and IsUnclaimed('.{#Ext}')
  #endif
#endsub
; one kind: its ProgID (name in the wizard's language, icon, how it opens), then each of its extensions
#sub KindLines
  #expr ProgIds = ProgIds + " StellarVisor." + Kind
Root: HKA; Subkey: "Software\Classes\StellarVisor.{#Kind}"; ValueType: string; ValueName: ""; ValueData: "{cm:Type{#Msg}}"; Flags: uninsdeletekey; Check: WantFiles
Root: HKA; Subkey: "Software\Classes\StellarVisor.{#Kind}\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\icons\{#Icon}.ico"; Check: WantFiles
Root: HKA; Subkey: "Software\Classes\StellarVisor.{#Kind}\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#AppExe}"" ""%1"""; Check: WantFiles
  #for {Rest = Rest; Rest != ""; Rest = Pos(" ", Rest) ? Copy(Rest, Pos(" ", Rest) + 1, Len(Rest)) : ""} ExtLines
#endsub
#define Type(str K, str M, str I, int C, str E) Kind = K, Msg = M, Icon = I, Claim = C, Rest = E
; the kinds of src-tauri/tauri.conf.json ("fileAssociations"): default where unclaimed
#expr Type("Markdown", "Markdown", "markdown", 1, "md markdown mdown mkd")
#expr KindLines
#expr Type("Text", "Text", "text", 1, "txt conf")
#expr KindLines
#expr Type("Log", "Log", "log", 1, "log")
#expr KindLines
#expr Type("Json", "Json", "json", 1, "json jsonc")
#expr KindLines
#expr Type("Yaml", "Yaml", "yaml", 1, "yaml yml")
#expr KindLines
#expr Type("Toml", "Toml", "toml", 1, "toml")
#expr KindLines
#expr Type("Table", "Table", "table", 1, "csv tsv")
#expr KindLines
#expr Type("Book", "Book", "book", 1, "epub")
#expr KindLines
#expr Type("Mail", "Mail", "mail", 1, "eml")
#expr KindLines
#expr Type("Database", "Database", "database", 1, "sqlite sqlite3 db3")
#expr KindLines
#expr Type("Model", "Model", "model", 1, "stl")
#expr KindLines
#expr Type("ModelObj", "Model", "model", 1, "obj")
#expr KindLines
; only offered under "Open with": these keep their usual apps
#expr Type("Word", "Word", "word", 0, "docx")
#expr KindLines
#expr Type("Pdf", "Pdf", "pdf", 0, "pdf")
#expr KindLines
#expr Type("Zip", "Zip", "zip", 0, "zip")
#expr KindLines
#expr Type("Font", "Font", "font", 0, "ttf otf woff woff2")
#expr KindLines
#expr Type("Image", "Image", "image", 0, "png jpg jpeg gif webp bmp svg ico avif")
#expr KindLines

[Run]
; (an all-users install runs elevated: the bootstrapper is checked and run from a copy in the install folder, where
; only administrators can write, never from the user's %TEMP%; see WebView2SetupTrusted)
Filename: "{code:WebView2Setup}"; Parameters: "/silent /install"; StatusMsg: "{cm:RunWebView}"; Check: NeedsWebView2 and WebView2SetupTrusted; Flags: waituntilterminated

[UninstallDelete]
; the WebView2 bootstrapper's copy of an all-users install (normally deleted at the end of Setup)
Type: filesandordirs; Name: "{app}\webview2"
Type: dirifempty; Name: "{app}\icons"

[Code]
const
  WebView2Key = 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  WebView2Key32 = 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  HintColor = $C3AB9E;  { #9EABC3, the app's muted text (TColor is BGR) }
  { what [Registry] writes, for removing it again: every extension, every ProgID }
  AllExts = '{#Trim(AllExts)}';
  ProgIds = '{#Trim(ProgIds)}';

var
  OptionsPage: TWizardPage;
  DesktopBox, FilesBox, RunBox: TNewCheckBox;
  FilesHint: TNewStaticText;
  WasDesktop: Boolean;

function BoolArg(B: Boolean): String;
begin
  if B then Result := '1' else Result := '0';
end;

{ ---------- WebView2 ---------- }

function HasWebView2In(Root: Integer; Key: String): Boolean;
var
  V: String;
begin
  Result := RegQueryStringValue(Root, Key, 'pv', V) and (V <> '') and (V <> '0.0.0.0');
end;

{ Microsoft's documented check: the runtime's version under EdgeUpdate, per machine or per user }
function NeedsWebView2: Boolean;
begin
  Result := not (HasWebView2In(HKLM, WebView2Key32) or HasWebView2In(HKLM, WebView2Key) or
                 HasWebView2In(HKCU, WebView2Key));
end;

{ Where the WebView2 bootstrapper runs from. Setup's temporary folder is inside the user's %TEMP%, which any program
  running as the user can change: fine for a per-user install (Setup is not elevated), but an all-users install runs
  elevated, so there it is copied into the install folder (Program Files: administrators only) and checked and run
  from that copy, which is deleted at the end. }
function WebView2Setup(Param: String): String;
begin
  if IsAdminInstallMode then
    Result := ExpandConstant('{app}\webview2\MicrosoftEdgeWebview2Setup.exe')
  else
    Result := ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe');
end;

{ the downloaded bootstrapper only runs if Windows says it is signed by Microsoft. PowerShell gets only its own
  modules (an elevated PowerShell would otherwise look in the user's Documents\WindowsPowerShell\Modules first). }
function WebView2SetupTrusted: Boolean;
var
  F: String;
  Code: Integer;
begin
  F := WebView2Setup('');
  if IsAdminInstallMode then
  begin
    ForceDirectories(ExtractFileDir(F));
    DeleteFile(F);
    if not CopyFile(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), F, False) then
    begin
      Log('Could not copy the WebView2 bootstrapper into the install folder: not running it.');
      Result := False;
      exit;
    end;
  end;
  Result := Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -NonInteractive -Command "$env:PSModulePath = $PSHOME + ''\Modules''; ' +
    'Import-Module ($PSHOME + ''\Modules\Microsoft.PowerShell.Security''); ' +
    '$s = Microsoft.PowerShell.Security\Get-AuthenticodeSignature -LiteralPath ''' + F + '''; ' +
    'if ($s.Status -eq ''Valid'' -and $s.SignerCertificate.Subject -match ''O=Microsoft Corporation'') { exit 0 } else { exit 1 }"',
    '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
  if not Result then
    Log('The downloaded WebView2 bootstrapper is not signed by Microsoft: not running it.');
end;

{ ---------- file types ---------- }

function ClassesRoot: Integer;
begin
  if IsAdminInstallMode then Result := HKLM else Result := HKCU;
end;

{ An extension gets StellarVisor as its default only if Windows has none for it (or it is already ours): an app the
  user or Windows already set is never replaced. HKCR is the merged view of the user's and the machine's classes. }
function IsUnclaimed(Ext: String): Boolean;
var
  V: String;
begin
  Result := not RegQueryStringValue(HKCR, Ext, '', V) or (Trim(V) = '') or (Pos('StellarVisor.', V) = 1);
  if not Result then
    Log(Ext + ' already opens with ' + V + ': StellarVisor is only added to its Open with list.');
end;

function NextWord(var S: String): String;
var
  P: Integer;
begin
  S := Trim(S);
  P := Pos(' ', S);
  if P = 0 then
  begin
    Result := S;
    S := '';
  end
  else
  begin
    Result := Copy(S, 1, P - 1);
    S := Copy(S, P + 1, Length(S));
  end;
end;

{ Everything [Registry] writes for the file types, removed: by the uninstaller, and by Setup when the option is
  turned off on a later install. An extension's default is only removed if it is still ours. }
procedure RemoveFileTypes;
var
  Root: Integer;
  Exts, Progs, Ext, Prog, Key, V: String;
begin
  Root := ClassesRoot;
  Exts := AllExts;
  while Exts <> '' do
  begin
    Ext := NextWord(Exts);
    Key := 'Software\Classes\' + Ext;
    Progs := ProgIds;
    while Progs <> '' do
      RegDeleteValue(Root, Key + '\OpenWithProgids', NextWord(Progs));
    if RegQueryStringValue(Root, Key, '', V) and (Pos('StellarVisor.', V) = 1) then
      RegDeleteValue(Root, Key, '');
    RegDeleteKeyIfEmpty(Root, Key + '\OpenWithProgids');
    RegDeleteKeyIfEmpty(Root, Key);
  end;
  Progs := ProgIds;
  while Progs <> '' do
  begin
    Prog := NextWord(Progs);
    RegDeleteKeyIncludingSubkeys(Root, 'Software\Classes\' + Prog);
  end;
  RegDeleteKeyIncludingSubkeys(Root, 'Software\Classes\Applications\{#AppExe}');
end;

{ ---------- the options page ---------- }

procedure HintClick(Sender: TObject);
begin
  if Sender = FilesHint then FilesBox.Checked := not FilesBox.Checked;
end;

function AddOption(const Caption, Hint: String; Checked: Boolean; var Top: Integer;
                   var HintLabel: TNewStaticText): TNewCheckBox;
begin
  Result := TNewCheckBox.Create(OptionsPage);
  Result.Parent := OptionsPage.Surface;
  Result.Left := 0;
  Result.Top := Top;
  Result.Width := OptionsPage.SurfaceWidth;
  Result.Height := ScaleY(19);
  Result.Caption := Caption;
  Result.Checked := Checked;
  Top := Top + Result.Height;
  HintLabel := nil;
  if Hint <> '' then
  begin
    HintLabel := TNewStaticText.Create(OptionsPage);
    HintLabel.Parent := OptionsPage.Surface;
    HintLabel.AutoSize := False;
    HintLabel.WordWrap := True;
    HintLabel.Left := ScaleX(21);
    HintLabel.Top := Top;
    HintLabel.Width := OptionsPage.SurfaceWidth - HintLabel.Left;
    HintLabel.Caption := Hint;
    HintLabel.StyleElements := HintLabel.StyleElements - [seFont];
    HintLabel.Font.Color := HintColor;
    HintLabel.OnClick := @HintClick;
    HintLabel.AdjustHeight;
    Top := Top + HintLabel.Height;
  end;
  Top := Top + ScaleY(14);
end;

procedure CreateOptionsPage;
var
  Top: Integer;
  NoHint: TNewStaticText;
begin
  OptionsPage := CreateCustomPage(wpSelectDir, CustomMessage('OptionsTitle'), CustomMessage('OptionsDesc'));
  Top := ScaleY(4);
  { the desktop shortcut is off by default (on again if it is there from a previous install); files open with
    StellarVisor unless a previous install said otherwise; it opens at the end of a normal (not silent) install }
  DesktopBox := AddOption(CustomMessage('OptDesktop'), '', WasDesktop, Top, NoHint);
  FilesBox := AddOption(CustomMessage('OptFiles'), CustomMessage('OptFilesHint'),
                        GetPreviousData('OpenFiles', '1') = '1', Top, FilesHint);
  RunBox := AddOption(CustomMessage('OptRun'), '', not WizardSilent, Top, NoHint);
end;

{ /OPTIONS=desktop,files,run sets the options from the command line (silent installs) }
procedure ApplyCommandLine;
var
  Opts: String;
begin
  Opts := ExpandConstant('{param:OPTIONS|?}');
  if Opts <> '?' then
  begin
    Opts := ',' + Lowercase(Opts) + ',';
    DesktopBox.Checked := Pos(',desktop,', Opts) > 0;
    FilesBox.Checked := Pos(',files,', Opts) > 0;
    RunBox.Checked := Pos(',run,', Opts) > 0;
  end;
end;

{ ---------- the welcome page: what gets installed, what it needs, where it lives ---------- }

procedure LinkClick(Sender: TObject; const Link: String; LinkType: TSysLinkType);
var
  Code: Integer;
begin
  ShellExecAsOriginalUser('open', '{#AppUrl}', '', '', SW_SHOWNORMAL, ewNoWait, Code);
end;

function AddWelcomeLine(const Text: String; Top: Integer): TNewStaticText;
begin
  Result := TNewStaticText.Create(WizardForm);
  Result.Parent := WizardForm.WelcomePage;
  Result.AutoSize := False;
  Result.WordWrap := True;
  Result.Left := WizardForm.WelcomeLabel2.Left;
  Result.Top := Top;
  Result.Width := WizardForm.WelcomeLabel2.Width;
  Result.Caption := Text;
  Result.StyleElements := Result.StyleElements - [seFont];
  Result.Font.Color := HintColor;
  Result.AdjustHeight;
end;

procedure DecorateWelcomePage;
var
  Top: Integer;
  Link: TNewLinkLabel;
begin
  { ClickNext is blank, so the text ends in empty lines: drop them before measuring }
  WizardForm.WelcomeLabel2.Caption := TrimRight(WizardForm.WelcomeLabel2.Caption);
  WizardForm.WelcomeLabel2.AdjustHeight;
  Top := WizardForm.WelcomeLabel2.Top + WizardForm.WelcomeLabel2.Height + ScaleY(18);
  Top := Top + AddWelcomeLine(CustomMessage('InfoInstalls'), Top).Height + ScaleY(8);
  Top := Top + AddWelcomeLine(CustomMessage('InfoRequires'), Top).Height + ScaleY(8);
  Top := Top + AddWelcomeLine(CustomMessage('InfoFree'), Top).Height + ScaleY(14);
  Link := TNewLinkLabel.Create(WizardForm);
  Link.Parent := WizardForm.WelcomePage;
  Link.AutoSize := False;
  Link.Left := WizardForm.WelcomeLabel2.Left;
  Link.Top := Top;
  Link.Width := WizardForm.WelcomeLabel2.Width;
  Link.Caption := '<a id="github">' + CustomMessage('LinkGitHub') + '</a>';
  Link.UseVisualStyle := HighContrastActive;
  Link.OnLinkClick := @LinkClick;
  Link.AdjustHeight;
end;

{ ---------- wizard events ---------- }

procedure InitializeWizard;
begin
  WasDesktop := FileExists(ExpandConstant('{autodesktop}\{#AppName}.lnk'));
  CreateOptionsPage;
  ApplyCommandLine;
  DecorateWelcomePage;
end;

procedure RegisterPreviousData(PreviousDataKey: Integer);
begin
  SetPreviousData(PreviousDataKey, 'OpenFiles', BoolArg(FilesBox.Checked));
end;

function WantDesktopIcon: Boolean;
begin
  Result := DesktopBox.Checked;
end;

function WantFiles: Boolean;
begin
  Result := FilesBox.Checked;
end;

{ the ready page is skipped, so the options page is the last step before installing: say so on the button }
procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = OptionsPage.ID then
    WizardForm.NextButton.Caption := SetupMessage(msgButtonInstall);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
begin
  if CurStep = ssPostInstall then
  begin
    if not FilesBox.Checked then
    begin
      Log('Files do not open with StellarVisor: removing its file types, if a previous install added them.');
      RemoveFileTypes;
    end;
    if WasDesktop and not DesktopBox.Checked then
      DeleteFile(ExpandConstant('{autodesktop}\{#AppName}.lnk'));
  end
  else if CurStep = ssDone then
  begin
    if IsAdminInstallMode then
      DelTree(ExpandConstant('{app}\webview2'), True, True, True);
    { as the user who ran Setup (not elevated), once the wizard has closed }
    if RunBox.Checked then
      ExecAsOriginalUser(ExpandConstant('{app}\{#AppExe}'), '', ExpandConstant('{app}'), SW_SHOWNORMAL, ewNoWait, Code);
  end;
end;

{ ---------- uninstall ---------- }

{ StellarVisor has no "quit" command: each copy running from this folder is asked to close its window (as the close
  button does), and ended if it is still there after 8 seconds, so its program file can be removed }
procedure CloseRunningApp;
var
  Exe: String;
  Code: Integer;
begin
  Exe := ExpandConstant('{app}\{#AppExe}');
  StringChangeEx(Exe, '''', '''''', True);
  Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -NonInteractive -Command "$p = @(Get-Process -Name stellarvisor -ErrorAction SilentlyContinue | ' +
    'Where-Object { $_.Path -eq ''' + Exe + ''' }); $p | ForEach-Object { [void]$_.CloseMainWindow() }; ' +
    '$p | ForEach-Object { if (-not $_.WaitForExit(8000)) { $_.Kill() } }"',
    '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Data: String;
begin
  if CurUninstallStep = usUninstall then
  begin
    CloseRunningApp;
    RemoveFileTypes;
  end
  else if CurUninstallStep = usPostUninstall then
  begin
    { the app's settings live in its WebView2 profile, %LOCALAPPDATA%\<identifier> }
    Data := ExpandConstant('{localappdata}\{#AppId}');
    if DirExists(Data) and not UninstallSilent then
      if MsgBox(CustomMessage('UninstRemoveData'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      begin
        DelTree(Data, True, True, True);
        DelTree(ExpandConstant('{userappdata}\{#AppId}'), True, True, True);
      end;
  end;
end;

// /DSavePP=<file> writes the script as the preprocessor expanded it, to check the [Registry] lines it generates
#ifdef SavePP
  #expr SaveToFile(SavePP)
#endif
