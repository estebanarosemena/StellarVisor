; StellarVisor installer (Inno Setup 6.7 or later), built the same way as StellarHub's. packaging/build-installer.ps1
; draws the artwork (tools/make_installer_assets.py) and calls:
;   ISCC.exe /DAppVersion=1.14.0 /DAppExeSrc=<full path of stellarvisor.exe> /DThumbsDllSrc=<full path of
;            stellarvisor_thumbs.dll> packaging\StellarVisor.iss
; (AppExeSrc: an absolute path, or one relative to this folder; in CI it is src-tauri\target\release\stellarvisor.exe.
; ThumbsDllSrc: the PDF thumbnail handler built from packaging/thumbs, in CI
; packaging\thumbs\target\x86_64-pc-windows-msvc\release\stellarvisor_thumbs.dll)
;
; What it does, and nothing else: copies stellarvisor.exe (the whole app: Tauri embeds the interface in it), the
; LICENSE and the file-type icons to the user's own programs folder (%LOCALAPPDATA%\Programs, no administrator rights,
; no Windows prompt) or, if the user picks "for all users", to Program Files; adds a Start menu shortcut, downloads and
; installs the WebView2 runtime from Microsoft only if Windows lacks it, applies the choices made on the options page
; (desktop shortcut, which kinds of files open with StellarVisor, opening it at the end) and registers a normal
; uninstaller.
;
; The registry, under HKCU (per-user install) or HKLM (all users, 64-bit view); HKA in [Registry] is that root:
; - always, whatever is ticked: StellarVisor as an application. Software\Classes\Applications\stellarvisor.exe
;   (FriendlyAppName, DefaultIcon, shell\open\command, SupportedTypes = every extension below), so Windows offers it
;   under "Open with" > "Choose another app" for all of them; and RegisteredApplications\StellarVisor ->
;   Software\StellarVisor\Capabilities (name, description, icon, FileAssociations), so it is listed in Settings > Apps >
;   Default apps.
; - per kind, only if ticked on the options page (a list of the kinds, each with its icon; a first install ticks PDF,
;   Word documents and Markdown, an upgrade keeps the previous choice): its ProgID StellarVisor.<Kind> (name in the
;   wizard's language, icon from {app}\icons, open command), listed in each extension's OpenWithProgids and in
;   Capabilities\FileAssociations; it also becomes the extension's default, but only where there is none yet (no
;   default in HKCR and no UserChoice): an app the user or Windows already set is never replaced. An unticked kind gets
;   nothing, and what an earlier install wrote for it is removed.
; - with the PDF kind only: PDF page thumbnails in File Explorer. {app}\stellarvisor_thumbs.dll (packaging/thumbs) is a
;   thumbnail handler that draws a PDF's first page with Windows' own renderer: its class
;   Software\Classes\CLSID\{ECA95906-...} (InprocServer32 = the DLL, ThreadingModel Apartment; Explorer runs it in its
;   isolated surrogate process, DisableProcessIsolation is never set), an entry in Shell Extensions\Approved, and the
;   thumbnail handler key ShellEx\{e357fccd-a995-4576-b01f-234630154e96} = that class under StellarVisor.Pdf and, so
;   that it works whichever app opens PDFs, under .pdf and SystemFileAssociations\.pdf, but only if neither has another
;   app's thumbnail handler (an empty value, as Windows leaves on .pdf, is none): another app's is never replaced.
;   Not under Applications\stellarvisor.exe: that key is shared by every extension StellarVisor opens, and a PDF
;   handler there would take the thumbnails of images and others whose default is StellarVisor.
; Uninstalling removes all of it (a thumbnail key only where it still names StellarVisor's class); Explorer is told
; each time (ChangesAssociations).
;
; Upgrading from 1.12-1.14, which came with Tauri's own installers: that copy (NSIS, %LOCALAPPDATA%\StellarVisor; or
; the MSI, for all users, removed only by an all-users install) is uninstalled silently first, keeping the settings,
; so there is one StellarVisor and its old uninstaller can't later delete the file types of this one (same ProgIDs).
;
; /ALLUSERS and /CURRENTUSER choose the mode from the command line, and they win over everything: /CURRENTUSER on a PC
; with an all-users install makes a second, per-user copy (Inno Setup reads the previous mode only without them). With
; neither, an existing install keeps its mode (UsePreviousPrivileges), so an all-users one upgrades in place; a silent
; first install with /SUPPRESSMSGBOXES is for the current user. The app's own updater passes the mode it runs in.
; The wizard follows the Windows display language (English, Spanish, Portuguese, Italian, French, Chinese, Japanese or
; Russian); /LANG=spanish (english, portuguese, italian, french, chinesesimplified, japanese, russian) forces one.
; Silent installs keep the previous choices, or use the defaults on a first install (StellarVisor is not opened at the
; end). They can also set the options:
;   /OPTIONS=desktop,run   (the ones listed are turned on, the rest off)
;   /FILES=pdf,docx,md     (the kinds that open with StellarVisor, the rest get nothing; /FILES=all and /FILES=none
;                          work too. Without /FILES: the previous choice, or pdf,docx,md on a first install.)
;   The kinds: pdf docx md txt epub eml ics mermaid (documents), csv json yaml toml xml log sqlite (data), zip images
;   audio video fonts 3d subs vcf (media and more).
;   Developer and system files: mht (documents), diff evtx (data), cert (media and more).
;   Phone and camera photos, 3D printing: photos gcode (media and more).
;   Office, notebooks and money: pptx ipynb (documents), bank xsig (data); an .xml invoice opens with the xml kind.
;   Office files, mail and markup: odt msg markup (documents), xlsx po (data).

#ifndef AppVersion
  #error Pass the version: ISCC /DAppVersion=x.y.z /DAppExeSrc=<path of stellarvisor.exe> StellarVisor.iss
#endif
#ifndef AppExeSrc
  #error Pass the program: ISCC /DAppExeSrc=<path of stellarvisor.exe> /DAppVersion=x.y.z StellarVisor.iss
#endif
#ifndef ThumbsDllSrc
  #error Pass the PDF thumbnail handler: ISCC /DThumbsDllSrc=<path of stellarvisor_thumbs.dll> StellarVisor.iss
#endif

#define AppName "StellarVisor"
#define AppExe "stellarvisor.exe"
#define AppUrl "https://github.com/estebanarosemena/StellarVisor"
; the app's identifier (src-tauri/tauri.conf.json): its shortcuts' AppUserModelID and the folder of its data
#define AppId "com.estebanarosemena.stellarvisor"
#define A "..\build\installer-assets\"
; the PDF thumbnail handler (packaging/thumbs): its file and its class, the same GUID as CLSID_PDF_THUMBNAILS in
; packaging/thumbs/src/lib.rs (change both or none). Braces are doubled where Inno would read them as a constant.
#define ThumbsDll "stellarvisor_thumbs.dll"
#define ThumbGuid "ECA95906-5CC6-4FE0-A488-EAEEB78B66C9"
#define ThumbClsid "{{" + ThumbGuid + "}"
; IThumbnailProvider's interface: the key Explorer looks up for a type's thumbnail handler
#define ThumbKey "ShellEx\{{e357fccd-a995-4576-b01f-234630154e96}"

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
; "Install for me only (recommended)" or "for all users", and /ALLUSERS or /CURRENTUSER decide silently. Without
; them, an install that already exists keeps its mode, so an all-users install upgrades in place.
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
; one Setup at a time: a second one (started by hand while an update installs) says so instead of writing the same
; files and registry keys at once
SetupMutex=StellarVisorSetup,Global\StellarVisorSetup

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
english.OptFilesHint=A ticked kind opens with StellarVisor when no other app is set for it yet; apps you already chose stay as they are. StellarVisor is offered under "Open with" for every kind.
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
english.TypeZip=Compressed archive
english.TypeFont=Font
english.TypeImage=Image
english.TypeXml=XML document
english.TypeDiagram=Mermaid diagram
english.TypeSubtitles=Subtitles
english.TypeCalendar=Calendar
english.TypeContacts=Contacts (vCard)
english.TypeAudio=Audio file
english.TypeVideo=Video file
english.GroupDocs=Documents
english.GroupData=Data
english.GroupMore=Media and more
english.KindPdf=PDF
english.KindWord=Word documents
english.KindMarkdown=Markdown
english.KindText=Plain text
english.KindBook=E-books
english.KindMail=Emails
english.KindTable=Tables (CSV)
english.KindJson=JSON
english.KindYaml=YAML
english.KindToml=TOML
english.KindXml=XML
english.KindLog=Logs
english.KindDatabase=SQLite databases
english.KindImage=Images
english.KindFont=Fonts
english.KindModel=3D models
english.KindZip=ZIP, 7z, RAR, TAR
english.KindDiagram=Diagrams (Mermaid)
english.KindSubtitles=Subtitles
english.KindCalendar=Calendars
english.KindContacts=Contacts
english.KindAudio=Music and audio
english.KindVideo=Videos
english.TypePatch=Patch (diff)
english.TypeCertificate=Certificate
english.TypeEvents=Windows event log
english.TypeWebArchive=Web archive (MHT)
english.KindPatch=Diffs and patches
english.KindCertificate=Certificates
english.KindEvents=Event logs
english.KindWebArchive=Web archives
english.TypePhoto=Photo (HEIC or RAW)
english.TypeGcode=3D printing file (G-code)
english.KindPhoto=Photos (HEIC, RAW)
english.KindGcode=3D printing
english.TypeSlides=Presentation
english.TypeNotebook=Jupyter notebook
english.TypeBank=Bank statement
english.TypeInvoice=Electronic invoice
english.KindSlides=Presentations
english.KindNotebook=Jupyter notebooks
english.KindBank=Bank statements
english.KindInvoice=Electronic invoices
english.TypeDocument=Document
english.TypeOutlook=Outlook message
english.TypeMarkup=Markup document
english.TypeWorkbook=Spreadsheet
english.TypeTranslation=Translation
english.KindDocument=OpenDocument, RTF and old Word
english.KindOutlook=Outlook messages and mailboxes
english.KindMarkup=reStructuredText, Org, AsciiDoc, LaTeX
english.KindWorkbook=Excel and LibreOffice sheets
english.KindTranslation=Translations (.po)

spanish.AppTagline=Un lector y editor muy ligero para tus archivos
spanish.InfoInstalls=Instala StellarVisor. Si Windows aún no tiene Microsoft Edge WebView2 Runtime, también lo descarga de Microsoft y lo instala.
spanish.InfoRequires=Requiere Windows 10 (versión 1809) o posterior, de 64 bits.
spanish.InfoFree=Gratis y de código abierto, con licencia GNU GPL v3. Sin anuncios ni cuentas.
spanish.LinkGitHub=StellarVisor en GitHub
spanish.OptionsTitle=Elige tus opciones
spanish.OptionsDesc=Unas pocas decisiones antes de instalar StellarVisor.
spanish.OptDesktop=Crear un acceso directo en el escritorio
spanish.OptFiles=Abrir estos archivos con StellarVisor
spanish.OptFilesHint=Un tipo marcado se abre con StellarVisor cuando aún no tiene otra aplicación asignada; las aplicaciones que ya elegiste no cambian. StellarVisor aparece en «Abrir con» para todos los tipos.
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
spanish.TypeZip=Archivo comprimido
spanish.TypeFont=Fuente
spanish.TypeImage=Imagen
spanish.TypeXml=Documento XML
spanish.TypeDiagram=Diagrama Mermaid
spanish.TypeSubtitles=Subtítulos
spanish.TypeCalendar=Calendario
spanish.TypeContacts=Contactos (vCard)
spanish.TypeAudio=Archivo de audio
spanish.TypeVideo=Archivo de vídeo
spanish.GroupDocs=Documentos
spanish.GroupData=Datos
spanish.GroupMore=Multimedia y más
spanish.KindPdf=PDF
spanish.KindWord=Documentos de Word
spanish.KindMarkdown=Markdown
spanish.KindText=Texto sin formato
spanish.KindBook=Libros electrónicos
spanish.KindMail=Correos
spanish.KindTable=Tablas (CSV)
spanish.KindJson=JSON
spanish.KindYaml=YAML
spanish.KindToml=TOML
spanish.KindXml=XML
spanish.KindLog=Registros
spanish.KindDatabase=Bases de datos SQLite
spanish.KindImage=Imágenes
spanish.KindFont=Fuentes
spanish.KindModel=Modelos 3D
spanish.KindZip=ZIP, 7z, RAR, TAR
spanish.KindDiagram=Diagramas (Mermaid)
spanish.KindSubtitles=Subtítulos
spanish.KindCalendar=Calendarios
spanish.KindContacts=Contactos
spanish.KindAudio=Música y audio
spanish.KindVideo=Vídeos
spanish.TypePatch=Parche (diff)
spanish.TypeCertificate=Certificado
spanish.TypeEvents=Registro de eventos de Windows
spanish.TypeWebArchive=Archivo web (MHT)
spanish.KindPatch=Diffs y parches
spanish.KindCertificate=Certificados
spanish.KindEvents=Registros de eventos
spanish.KindWebArchive=Archivos web
spanish.TypePhoto=Foto (HEIC o RAW)
spanish.TypeGcode=Archivo de impresión 3D (G-code)
spanish.KindPhoto=Fotos (HEIC, RAW)
spanish.KindGcode=Impresión 3D
spanish.TypeSlides=Presentación
spanish.TypeNotebook=Cuaderno de Jupyter
spanish.TypeBank=Extracto bancario
spanish.TypeInvoice=Factura electrónica
spanish.KindSlides=Presentaciones
spanish.KindNotebook=Cuadernos de Jupyter
spanish.KindBank=Extractos bancarios
spanish.KindInvoice=Facturas electrónicas
spanish.TypeDocument=Documento
spanish.TypeOutlook=Mensaje de Outlook
spanish.TypeMarkup=Documento de marcado
spanish.TypeWorkbook=Hoja de cálculo
spanish.TypeTranslation=Traducción
spanish.KindDocument=OpenDocument, RTF y Word antiguo
spanish.KindOutlook=Mensajes de Outlook y buzones
spanish.KindMarkup=reStructuredText, Org, AsciiDoc, LaTeX
spanish.KindWorkbook=Hojas de Excel y LibreOffice
spanish.KindTranslation=Traducciones (.po)

portuguese.AppTagline=Um leitor e editor muito leve para os seus arquivos
portuguese.InfoInstalls=Instala o StellarVisor. Se o Windows ainda não tiver o Microsoft Edge WebView2 Runtime, ele também é baixado da Microsoft e instalado.
portuguese.InfoRequires=Requer o Windows 10 (versão 1809) ou posterior, de 64 bits.
portuguese.InfoFree=Gratuito e de código aberto, sob a licença GNU GPL v3. Sem anúncios e sem conta.
portuguese.LinkGitHub=StellarVisor no GitHub
portuguese.OptionsTitle=Escolha suas opções
portuguese.OptionsDesc=Algumas escolhas antes de instalar o StellarVisor.
portuguese.OptDesktop=Criar um atalho na área de trabalho
portuguese.OptFiles=Abrir estes arquivos com o StellarVisor
portuguese.OptFilesHint=Um tipo marcado abre com o StellarVisor quando ainda não há outro aplicativo definido para ele; os aplicativos que você já escolheu continuam iguais. O StellarVisor aparece em "Abrir com" para todos os tipos.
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
portuguese.TypeZip=Arquivo compactado
portuguese.TypeFont=Fonte
portuguese.TypeImage=Imagem
portuguese.TypeXml=Documento XML
portuguese.TypeDiagram=Diagrama Mermaid
portuguese.TypeSubtitles=Legendas
portuguese.TypeCalendar=Calendário
portuguese.TypeContacts=Contatos (vCard)
portuguese.TypeAudio=Arquivo de áudio
portuguese.TypeVideo=Arquivo de vídeo
portuguese.GroupDocs=Documentos
portuguese.GroupData=Dados
portuguese.GroupMore=Mídia e mais
portuguese.KindPdf=PDF
portuguese.KindWord=Documentos do Word
portuguese.KindMarkdown=Markdown
portuguese.KindText=Texto simples
portuguese.KindBook=Livros digitais
portuguese.KindMail=E-mails
portuguese.KindTable=Tabelas (CSV)
portuguese.KindJson=JSON
portuguese.KindYaml=YAML
portuguese.KindToml=TOML
portuguese.KindXml=XML
portuguese.KindLog=Logs
portuguese.KindDatabase=Bancos de dados SQLite
portuguese.KindImage=Imagens
portuguese.KindFont=Fontes
portuguese.KindModel=Modelos 3D
portuguese.KindZip=ZIP, 7z, RAR, TAR
portuguese.KindDiagram=Diagramas (Mermaid)
portuguese.KindSubtitles=Legendas
portuguese.KindCalendar=Calendários
portuguese.KindContacts=Contatos
portuguese.KindAudio=Música e áudio
portuguese.KindVideo=Vídeos
portuguese.TypePatch=Patch (diff)
portuguese.TypeCertificate=Certificado
portuguese.TypeEvents=Log de eventos do Windows
portuguese.TypeWebArchive=Arquivo da web (MHT)
portuguese.KindPatch=Diffs e patches
portuguese.KindCertificate=Certificados
portuguese.KindEvents=Logs de eventos
portuguese.KindWebArchive=Arquivos da web
portuguese.TypePhoto=Foto (HEIC ou RAW)
portuguese.TypeGcode=Arquivo de impressão 3D (G-code)
portuguese.KindPhoto=Fotos (HEIC, RAW)
portuguese.KindGcode=Impressão 3D
portuguese.TypeSlides=Apresentação
portuguese.TypeNotebook=Notebook do Jupyter
portuguese.TypeBank=Extrato bancário
portuguese.TypeInvoice=Fatura eletrônica
portuguese.KindSlides=Apresentações
portuguese.KindNotebook=Notebooks do Jupyter
portuguese.KindBank=Extratos bancários
portuguese.KindInvoice=Faturas eletrônicas
portuguese.TypeDocument=Documento
portuguese.TypeOutlook=Mensagem do Outlook
portuguese.TypeMarkup=Documento de marcação
portuguese.TypeWorkbook=Planilha
portuguese.TypeTranslation=Tradução
portuguese.KindDocument=OpenDocument, RTF e Word antigo
portuguese.KindOutlook=Mensagens do Outlook e caixas de correio
portuguese.KindMarkup=reStructuredText, Org, AsciiDoc, LaTeX
portuguese.KindWorkbook=Planilhas do Excel e do LibreOffice
portuguese.KindTranslation=Traduções (.po)

italian.AppTagline=Un lettore ed editor leggerissimo per i tuoi file
italian.InfoInstalls=Installa StellarVisor. Se Windows non ha ancora Microsoft Edge WebView2 Runtime, viene scaricato da Microsoft e installato.
italian.InfoRequires=Richiede Windows 10 (versione 1809) o successivo, a 64 bit.
italian.InfoFree=Gratuito e open source, con licenza GNU GPL v3. Niente pubblicità, nessun account.
italian.LinkGitHub=StellarVisor su GitHub
italian.OptionsTitle=Scegli le tue opzioni
italian.OptionsDesc=Qualche scelta prima di installare StellarVisor.
italian.OptDesktop=Crea un collegamento sul desktop
italian.OptFiles=Apri questi file con StellarVisor
italian.OptFilesHint=Un tipo selezionato si apre con StellarVisor quando non ha ancora un'altra app; le app che hai già scelto restano come sono. StellarVisor compare in "Apri con" per tutti i tipi.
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
italian.TypeZip=Archivio compresso
italian.TypeFont=Font
italian.TypeImage=Immagine
italian.TypeXml=Documento XML
italian.TypeDiagram=Diagramma Mermaid
italian.TypeSubtitles=Sottotitoli
italian.TypeCalendar=Calendario
italian.TypeContacts=Contatti (vCard)
italian.TypeAudio=File audio
italian.TypeVideo=File video
italian.GroupDocs=Documenti
italian.GroupData=Dati
italian.GroupMore=Media e altro
italian.KindPdf=PDF
italian.KindWord=Documenti di Word
italian.KindMarkdown=Markdown
italian.KindText=Testo semplice
italian.KindBook=Libri elettronici
italian.KindMail=Email
italian.KindTable=Tabelle (CSV)
italian.KindJson=JSON
italian.KindYaml=YAML
italian.KindToml=TOML
italian.KindXml=XML
italian.KindLog=Log
italian.KindDatabase=Database SQLite
italian.KindImage=Immagini
italian.KindFont=Font
italian.KindModel=Modelli 3D
italian.KindZip=ZIP, 7z, RAR, TAR
italian.KindDiagram=Diagrammi (Mermaid)
italian.KindSubtitles=Sottotitoli
italian.KindCalendar=Calendari
italian.KindContacts=Contatti
italian.KindAudio=Musica e audio
italian.KindVideo=Video
italian.TypePatch=Patch (diff)
italian.TypeCertificate=Certificato
italian.TypeEvents=Registro eventi di Windows
italian.TypeWebArchive=Archivio web (MHT)
italian.KindPatch=Diff e patch
italian.KindCertificate=Certificati
italian.KindEvents=Registri eventi
italian.KindWebArchive=Archivi web
italian.TypePhoto=Foto (HEIC o RAW)
italian.TypeGcode=File di stampa 3D (G-code)
italian.KindPhoto=Foto (HEIC, RAW)
italian.KindGcode=Stampa 3D
italian.TypeSlides=Presentazione
italian.TypeNotebook=Notebook Jupyter
italian.TypeBank=Estratto conto
italian.TypeInvoice=Fattura elettronica
italian.KindSlides=Presentazioni
italian.KindNotebook=Notebook Jupyter
italian.KindBank=Estratti conto
italian.KindInvoice=Fatture elettroniche
italian.TypeDocument=Documento
italian.TypeOutlook=Messaggio di Outlook
italian.TypeMarkup=Documento di markup
italian.TypeWorkbook=Foglio di calcolo
italian.TypeTranslation=Traduzione
italian.KindDocument=OpenDocument, RTF e vecchio Word
italian.KindOutlook=Messaggi di Outlook e caselle di posta
italian.KindMarkup=reStructuredText, Org, AsciiDoc, LaTeX
italian.KindWorkbook=Fogli di Excel e LibreOffice
italian.KindTranslation=Traduzioni (.po)

french.AppTagline=Un lecteur et éditeur très léger pour vos fichiers
french.InfoInstalls=Installe StellarVisor. Si Windows n'a pas encore Microsoft Edge WebView2 Runtime, il est aussi téléchargé depuis Microsoft et installé.
french.InfoRequires=Nécessite Windows 10 (version 1809) ou ultérieur, 64 bits.
french.InfoFree=Gratuit et open source, sous licence GNU GPL v3. Sans publicité, sans compte.
french.LinkGitHub=StellarVisor sur GitHub
french.OptionsTitle=Choisissez vos options
french.OptionsDesc=Quelques choix avant d'installer StellarVisor.
french.OptDesktop=Créer un raccourci sur le bureau
french.OptFiles=Ouvrir ces fichiers avec StellarVisor
french.OptFilesHint=Un type coché s'ouvre avec StellarVisor quand aucune autre application ne lui est encore attribuée ; les applications que vous avez déjà choisies ne changent pas. StellarVisor est proposé dans « Ouvrir avec » pour tous les types.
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
french.TypeZip=Archive compressée
french.TypeFont=Police
french.TypeImage=Image
french.TypeXml=Document XML
french.TypeDiagram=Diagramme Mermaid
french.TypeSubtitles=Sous-titres
french.TypeCalendar=Calendrier
french.TypeContacts=Contacts (vCard)
french.TypeAudio=Fichier audio
french.TypeVideo=Fichier vidéo
french.GroupDocs=Documents
french.GroupData=Données
french.GroupMore=Médias et plus
french.KindPdf=PDF
french.KindWord=Documents Word
french.KindMarkdown=Markdown
french.KindText=Texte brut
french.KindBook=Livres numériques
french.KindMail=E-mails
french.KindTable=Tableaux (CSV)
french.KindJson=JSON
french.KindYaml=YAML
french.KindToml=TOML
french.KindXml=XML
french.KindLog=Journaux
french.KindDatabase=Bases SQLite
french.KindImage=Images
french.KindFont=Polices
french.KindModel=Modèles 3D
french.KindZip=ZIP, 7z, RAR, TAR
french.KindDiagram=Diagrammes (Mermaid)
french.KindSubtitles=Sous-titres
french.KindCalendar=Calendriers
french.KindContacts=Contacts
french.KindAudio=Musique et audio
french.KindVideo=Vidéos
french.TypePatch=Patch (diff)
french.TypeCertificate=Certificat
french.TypeEvents=Journal d'événements Windows
french.TypeWebArchive=Archive web (MHT)
french.KindPatch=Diffs et patchs
french.KindCertificate=Certificats
french.KindEvents=Journaux d'événements
french.KindWebArchive=Archives web
french.TypePhoto=Photo (HEIC ou RAW)
french.TypeGcode=Fichier d'impression 3D (G-code)
french.KindPhoto=Photos (HEIC, RAW)
french.KindGcode=Impression 3D
french.TypeSlides=Présentation
french.TypeNotebook=Notebook Jupyter
french.TypeBank=Relevé bancaire
french.TypeInvoice=Facture électronique
french.KindSlides=Présentations
french.KindNotebook=Notebooks Jupyter
french.KindBank=Relevés bancaires
french.KindInvoice=Factures électroniques
french.TypeDocument=Document
french.TypeOutlook=Message Outlook
french.TypeMarkup=Document balisé
french.TypeWorkbook=Classeur
french.TypeTranslation=Traduction
french.KindDocument=OpenDocument, RTF et ancien Word
french.KindOutlook=Messages Outlook et boîtes aux lettres
french.KindMarkup=reStructuredText, Org, AsciiDoc, LaTeX
french.KindWorkbook=Feuilles Excel et LibreOffice
french.KindTranslation=Traductions (.po)

chinesesimplified.AppTagline=一款非常轻巧的文件阅读器和编辑器
chinesesimplified.InfoInstalls=安装 StellarVisor。如果 Windows 尚未安装 Microsoft Edge WebView2 Runtime，也会从 Microsoft 下载并安装。
chinesesimplified.InfoRequires=需要 64 位 Windows 10（版本 1809）或更高版本。
chinesesimplified.InfoFree=免费开源，采用 GNU GPL v3 许可证。无广告，无需账户。
chinesesimplified.LinkGitHub=GitHub 上的 StellarVisor
chinesesimplified.OptionsTitle=选择您的选项
chinesesimplified.OptionsDesc=安装 StellarVisor 之前的几个选择。
chinesesimplified.OptDesktop=创建桌面快捷方式
chinesesimplified.OptFiles=使用 StellarVisor 打开这些文件
chinesesimplified.OptFilesHint=勾选的类型在尚未设置其他应用时用 StellarVisor 打开；您已选择的应用保持不变。所有类型的“打开方式”中都会提供 StellarVisor。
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
chinesesimplified.TypeZip=压缩文件
chinesesimplified.TypeFont=字体
chinesesimplified.TypeImage=图片
chinesesimplified.TypeXml=XML 文档
chinesesimplified.TypeDiagram=Mermaid 图表
chinesesimplified.TypeSubtitles=字幕
chinesesimplified.TypeCalendar=日历
chinesesimplified.TypeContacts=联系人 (vCard)
chinesesimplified.TypeAudio=音频文件
chinesesimplified.TypeVideo=视频文件
chinesesimplified.GroupDocs=文档
chinesesimplified.GroupData=数据
chinesesimplified.GroupMore=媒体及其他
chinesesimplified.KindPdf=PDF
chinesesimplified.KindWord=Word 文档
chinesesimplified.KindMarkdown=Markdown
chinesesimplified.KindText=纯文本
chinesesimplified.KindBook=电子书
chinesesimplified.KindMail=电子邮件
chinesesimplified.KindTable=表格 (CSV)
chinesesimplified.KindJson=JSON
chinesesimplified.KindYaml=YAML
chinesesimplified.KindToml=TOML
chinesesimplified.KindXml=XML
chinesesimplified.KindLog=日志
chinesesimplified.KindDatabase=SQLite 数据库
chinesesimplified.KindImage=图片
chinesesimplified.KindFont=字体
chinesesimplified.KindModel=3D 模型
chinesesimplified.KindZip=ZIP、7z、RAR、TAR
chinesesimplified.KindDiagram=图表 (Mermaid)
chinesesimplified.KindSubtitles=字幕
chinesesimplified.KindCalendar=日历
chinesesimplified.KindContacts=联系人
chinesesimplified.KindAudio=音乐和音频
chinesesimplified.KindVideo=视频
chinesesimplified.TypePatch=补丁 (diff)
chinesesimplified.TypeCertificate=证书
chinesesimplified.TypeEvents=Windows 事件日志
chinesesimplified.TypeWebArchive=网页存档 (MHT)
chinesesimplified.KindPatch=差异和补丁
chinesesimplified.KindCertificate=证书
chinesesimplified.KindEvents=事件日志
chinesesimplified.KindWebArchive=网页存档
chinesesimplified.TypePhoto=照片（HEIC 或 RAW）
chinesesimplified.TypeGcode=3D 打印文件（G-code）
chinesesimplified.KindPhoto=照片 (HEIC、RAW)
chinesesimplified.KindGcode=3D 打印
chinesesimplified.TypeSlides=演示文稿
chinesesimplified.TypeNotebook=Jupyter 笔记本
chinesesimplified.TypeBank=银行对账单
chinesesimplified.TypeInvoice=电子发票
chinesesimplified.KindSlides=演示文稿
chinesesimplified.KindNotebook=Jupyter 笔记本
chinesesimplified.KindBank=银行对账单
chinesesimplified.KindInvoice=电子发票
chinesesimplified.TypeDocument=文档
chinesesimplified.TypeOutlook=Outlook 邮件
chinesesimplified.TypeMarkup=标记文档
chinesesimplified.TypeWorkbook=电子表格
chinesesimplified.TypeTranslation=翻译
chinesesimplified.KindDocument=OpenDocument、RTF 和旧版 Word
chinesesimplified.KindOutlook=Outlook 邮件和邮箱
chinesesimplified.KindMarkup=reStructuredText、Org、AsciiDoc、LaTeX
chinesesimplified.KindWorkbook=Excel 和 LibreOffice 表格
chinesesimplified.KindTranslation=翻译 (.po)

japanese.AppTagline=ファイルのためのとても軽いリーダー兼エディター
japanese.InfoInstalls=StellarVisor をインストールします。Windows に Microsoft Edge WebView2 Runtime がまだない場合は、Microsoft からダウンロードしてインストールします。
japanese.InfoRequires=Windows 10 (バージョン 1809) 以降の 64 ビット版が必要です。
japanese.InfoFree=GNU GPL v3 ライセンスの無料のオープンソース ソフトウェアです。広告もアカウントもありません。
japanese.LinkGitHub=GitHub の StellarVisor
japanese.OptionsTitle=オプションの選択
japanese.OptionsDesc=StellarVisor をインストールする前に、いくつか選んでください。
japanese.OptDesktop=デスクトップにショートカットを作成する
japanese.OptFiles=これらのファイルを StellarVisor で開く
japanese.OptFilesHint=チェックした種類は、ほかのアプリがまだ設定されていない場合に StellarVisor で開きます。すでに選んだアプリはそのままです。StellarVisor はすべての種類の「プログラムから開く」に表示されます。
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
japanese.TypeZip=圧縮アーカイブ
japanese.TypeFont=フォント
japanese.TypeImage=画像
japanese.TypeXml=XML ドキュメント
japanese.TypeDiagram=Mermaid 図
japanese.TypeSubtitles=字幕
japanese.TypeCalendar=カレンダー
japanese.TypeContacts=連絡先 (vCard)
japanese.TypeAudio=オーディオ ファイル
japanese.TypeVideo=ビデオ ファイル
japanese.GroupDocs=ドキュメント
japanese.GroupData=データ
japanese.GroupMore=メディアなど
japanese.KindPdf=PDF
japanese.KindWord=Word 文書
japanese.KindMarkdown=Markdown
japanese.KindText=プレーン テキスト
japanese.KindBook=電子書籍
japanese.KindMail=電子メール
japanese.KindTable=表 (CSV)
japanese.KindJson=JSON
japanese.KindYaml=YAML
japanese.KindToml=TOML
japanese.KindXml=XML
japanese.KindLog=ログ
japanese.KindDatabase=SQLite データベース
japanese.KindImage=画像
japanese.KindFont=フォント
japanese.KindModel=3D モデル
japanese.KindZip=ZIP、7z、RAR、TAR
japanese.KindDiagram=図 (Mermaid)
japanese.KindSubtitles=字幕
japanese.KindCalendar=カレンダー
japanese.KindContacts=連絡先
japanese.KindAudio=音楽とオーディオ
japanese.KindVideo=ビデオ
japanese.TypePatch=パッチ (diff)
japanese.TypeCertificate=証明書
japanese.TypeEvents=Windows イベント ログ
japanese.TypeWebArchive=Web アーカイブ (MHT)
japanese.KindPatch=差分とパッチ
japanese.KindCertificate=証明書
japanese.KindEvents=イベント ログ
japanese.KindWebArchive=Web アーカイブ
japanese.TypePhoto=写真 (HEIC または RAW)
japanese.TypeGcode=3D プリント ファイル (G-code)
japanese.KindPhoto=写真 (HEIC、RAW)
japanese.KindGcode=3D プリント
japanese.TypeSlides=プレゼンテーション
japanese.TypeNotebook=Jupyter ノートブック
japanese.TypeBank=銀行明細
japanese.TypeInvoice=電子請求書
japanese.KindSlides=プレゼンテーション
japanese.KindNotebook=Jupyter ノートブック
japanese.KindBank=銀行明細
japanese.KindInvoice=電子請求書
japanese.TypeDocument=文書
japanese.TypeOutlook=Outlook メッセージ
japanese.TypeMarkup=マークアップ文書
japanese.TypeWorkbook=スプレッドシート
japanese.TypeTranslation=翻訳
japanese.KindDocument=OpenDocument、RTF、旧 Word
japanese.KindOutlook=Outlook メッセージとメールボックス
japanese.KindMarkup=reStructuredText、Org、AsciiDoc、LaTeX
japanese.KindWorkbook=Excel と LibreOffice のシート
japanese.KindTranslation=翻訳 (.po)

russian.AppTagline=Очень лёгкая программа для чтения и правки ваших файлов
russian.InfoInstalls=Устанавливает StellarVisor. Если в Windows ещё нет Microsoft Edge WebView2 Runtime, он тоже будет скачан с сайта Microsoft и установлен.
russian.InfoRequires=Требуется 64-разрядная Windows 10 (версия 1809) или новее.
russian.InfoFree=Бесплатная программа с открытым исходным кодом по лицензии GNU GPL v3. Без рекламы и учётных записей.
russian.LinkGitHub=StellarVisor на GitHub
russian.OptionsTitle=Выберите параметры
russian.OptionsDesc=Несколько настроек перед установкой StellarVisor.
russian.OptDesktop=Создать ярлык на рабочем столе
russian.OptFiles=Открывать эти файлы в StellarVisor
russian.OptFilesHint=Отмеченные типы будут открываться в StellarVisor, если для них ещё не выбрана другая программа; уже выбранные вами программы не изменятся. StellarVisor появится в меню «Открыть с помощью» для всех типов.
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
russian.TypeZip=Сжатый архив
russian.TypeFont=Шрифт
russian.TypeImage=Изображение
russian.TypeXml=Документ XML
russian.TypeDiagram=Диаграмма Mermaid
russian.TypeSubtitles=Субтитры
russian.TypeCalendar=Календарь
russian.TypeContacts=Контакты (vCard)
russian.TypeAudio=Аудиофайл
russian.TypeVideo=Видеофайл
russian.GroupDocs=Документы
russian.GroupData=Данные
russian.GroupMore=Медиа и прочее
russian.KindPdf=PDF
russian.KindWord=Документы Word
russian.KindMarkdown=Markdown
russian.KindText=Обычный текст
russian.KindBook=Электронные книги
russian.KindMail=Письма
russian.KindTable=Таблицы (CSV)
russian.KindJson=JSON
russian.KindYaml=YAML
russian.KindToml=TOML
russian.KindXml=XML
russian.KindLog=Журналы
russian.KindDatabase=Базы SQLite
russian.KindImage=Изображения
russian.KindFont=Шрифты
russian.KindModel=3D-модели
russian.KindZip=ZIP, 7z, RAR, TAR
russian.KindDiagram=Диаграммы (Mermaid)
russian.KindSubtitles=Субтитры
russian.KindCalendar=Календари
russian.KindContacts=Контакты
russian.KindAudio=Музыка и аудио
russian.KindVideo=Видео
russian.TypePatch=Патч (diff)
russian.TypeCertificate=Сертификат
russian.TypeEvents=Журнал событий Windows
russian.TypeWebArchive=Веб-архив (MHT)
russian.KindPatch=Диффы и патчи
russian.KindCertificate=Сертификаты
russian.KindEvents=Журналы событий
russian.KindWebArchive=Веб-архивы
russian.TypePhoto=Фото (HEIC или RAW)
russian.TypeGcode=Файл 3D-печати (G-code)
russian.KindPhoto=Фото (HEIC, RAW)
russian.KindGcode=3D-печать
russian.TypeSlides=Презентация
russian.TypeNotebook=Блокнот Jupyter
russian.TypeBank=Банковская выписка
russian.TypeInvoice=Электронный счёт
russian.KindSlides=Презентации
russian.KindNotebook=Блокноты Jupyter
russian.KindBank=Банковские выписки
russian.KindInvoice=Электронные счета
russian.TypeDocument=Документ
russian.TypeOutlook=Письмо Outlook
russian.TypeMarkup=Документ с разметкой
russian.TypeWorkbook=Электронная таблица
russian.TypeTranslation=Перевод
russian.KindDocument=OpenDocument, RTF и старый Word
russian.KindOutlook=Письма Outlook и почтовые ящики
russian.KindMarkup=reStructuredText, Org, AsciiDoc, LaTeX
russian.KindWorkbook=Листы Excel и LibreOffice
russian.KindTranslation=Переводы (.po)

[Files]
; the file-type icons (tools/make_installer_assets.py): the ProgIDs of the ticked kinds point at them, and the options
; page shows them (ExtractTemporaryFile: first in the list, so the solid archive does not unpack the program to get them)
Source: "{#A}icons\*.ico"; DestDir: "{app}\icons"; Flags: ignoreversion
Source: "{#AppExeSrc}"; DestDir: "{app}"; DestName: "{#AppExe}"; Flags: ignoreversion
; PDF thumbnails in File Explorer: always copied, registered only with the PDF kind ([Registry]). Explorer's surrogate
; (dllhost.exe) may hold it: Setup's Restart Manager offers to close it, and uninstalling an all-users install deletes it
; at the next restart if it is still in use
Source: "{#ThumbsDllSrc}"; DestDir: "{app}"; DestName: "{#ThumbsDll}"; Flags: ignoreversion uninsrestartdelete
Source: "..\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion
; the WebView2 bootstrapper comes straight from Microsoft, and only if Windows does not have the runtime yet
Source: "https://go.microsoft.com/fwlink/p/?LinkId=2124703"; DestDir: "{tmp}"; DestName: "MicrosoftEdgeWebview2Setup.exe"; ExternalSize: 2097152; Flags: external download ignoreversion deleteafterinstall; Check: NeedsWebView2

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"; AppUserModelID: "{#AppId}"; Comment: "{cm:AppTagline}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; AppUserModelID: "{#AppId}"; Comment: "{cm:AppTagline}"; Check: WantDesktopIcon

[Registry]
; ---- see the header. HKA is HKCU for a per-user install, HKLM for all users (the 64-bit view, as the install is 64-bit)
; StellarVisor as an application, whatever kinds are ticked: "Open with" offers it by this name and icon for every
; extension in SupportedTypes (written per extension below)
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}"; ValueType: string; ValueName: "FriendlyAppName"; ValueData: "{#AppName}"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\{#AppExe},0"
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#AppExe}"" ""%1"""
; Settings > Apps > Default apps: RegisteredApplications points at the Capabilities key, in the same root
Root: HKA; Subkey: "Software\{#AppName}"; Flags: uninsdeletekeyifempty
Root: HKA; Subkey: "Software\{#AppName}\Capabilities"; ValueType: string; ValueName: "ApplicationName"; ValueData: "{#AppName}"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\{#AppName}\Capabilities"; ValueType: string; ValueName: "ApplicationDescription"; ValueData: "{cm:AppTagline}"
Root: HKA; Subkey: "Software\{#AppName}\Capabilities"; ValueType: string; ValueName: "ApplicationIcon"; ValueData: "{app}\{#AppExe},0"
Root: HKA; Subkey: "Software\RegisteredApplications"; ValueType: string; ValueName: "{#AppName}"; ValueData: "Software\{#AppName}\Capabilities"; Flags: uninsdeletevalue
#define Kinds 0
#define Id ""
#define Kind ""
#define Icon ""
#define Group 0
#define Rest ""
#define Ext ""
#define ThisExts ""
#define AllExts ""
#define KindIds ""
#define KindProgs ""
#define KindIcons ""
#define KindGroups ""
#define KindExts ""
; one extension (the first word of Rest): offered under "Open with" in any case (SupportedTypes); if the kind is
; ticked (WantKind), its ProgID in the extension's OpenWithProgids and in Capabilities, and the extension's default
; only where it has none (IsUnclaimed)
#sub ExtLines
  #define Ext Pos(" ", Rest) ? Copy(Rest, 1, Pos(" ", Rest) - 1) : Rest
  #expr AllExts = AllExts + " ." + Ext
  #expr ThisExts = ThisExts + " ." + Ext
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}\SupportedTypes"; ValueType: string; ValueName: ".{#Ext}"; ValueData: ""
Root: HKA; Subkey: "Software\Classes\.{#Ext}"; Flags: uninsdeletekeyifempty; Check: WantKind({#Kinds})
Root: HKA; Subkey: "Software\Classes\.{#Ext}\OpenWithProgids"; ValueType: string; ValueName: "StellarVisor.{#Kind}"; ValueData: ""; Flags: uninsdeletevalue uninsdeletekeyifempty; Check: WantKind({#Kinds})
Root: HKA; Subkey: "Software\Classes\.{#Ext}"; ValueType: string; ValueName: ""; ValueData: "StellarVisor.{#Kind}"; Check: WantKind({#Kinds}) and IsUnclaimed('.{#Ext}')
Root: HKA; Subkey: "Software\{#AppName}\Capabilities\FileAssociations"; ValueType: string; ValueName: ".{#Ext}"; ValueData: "StellarVisor.{#Kind}"; Check: WantKind({#Kinds})
#endsub
; one kind: its ProgID if ticked (name in the wizard's language, icon, how it opens), then each of its extensions; the
; lists for [Code] (the page, removing a kind) grow by one entry
#sub KindLines
  #expr KindIds = KindIds + " " + Id
  #expr KindProgs = KindProgs + " " + Kind
  #expr KindIcons = KindIcons + " " + Icon
  #expr KindGroups = KindGroups + " " + Str(Group)
  #expr ThisExts = ""
Root: HKA; Subkey: "Software\Classes\StellarVisor.{#Kind}"; ValueType: string; ValueName: ""; ValueData: "{cm:Type{#Kind}}"; Flags: uninsdeletekey; Check: WantKind({#Kinds})
Root: HKA; Subkey: "Software\Classes\StellarVisor.{#Kind}\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\icons\{#Icon}.ico"; Check: WantKind({#Kinds})
Root: HKA; Subkey: "Software\Classes\StellarVisor.{#Kind}\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#AppExe}"" ""%1"""; Check: WantKind({#Kinds})
  #for {Rest = Rest; Rest != ""; Rest = Pos(" ", Rest) ? Copy(Rest, Pos(" ", Rest) + 1, Len(Rest)) : ""} ExtLines
  #expr KindExts = KindExts == "" ? Trim(ThisExts) : KindExts + "|" + Trim(ThisExts)
  #expr Kinds = Kinds + 1
#endsub
; Type(id on the command line, ProgID StellarVisor.<Kind> and its messages Kind<Kind>/Type<Kind>, icon, column on the
; options page, extensions). The page lists them in this order, column by column.
#define Type(str I, str K, str Ic, int G, str E) Id = I, Kind = K, Icon = Ic, Group = G, Rest = E
; documents
#expr Type("pdf", "Pdf", "pdf", 0, "pdf")
#expr KindLines
#expr Type("docx", "Word", "word", 0, "docx")
#expr KindLines
#expr Type("md", "Markdown", "markdown", 0, "md markdown mdown mkd")
#expr KindLines
#expr Type("txt", "Text", "text", 0, "txt conf")
#expr KindLines
#expr Type("epub", "Book", "book", 0, "epub mobi azw3 azw fb2 fbz cbz cbr cb7 cbt")
#expr KindLines
#expr Type("eml", "Mail", "mail", 0, "eml")
#expr KindLines
#expr Type("ics", "Calendar", "calendar", 0, "ics")
#expr KindLines
; (Mermaid in this column: its name is the longest of all, and the documents column has the room)
#expr Type("mermaid", "Diagram", "diagram", 0, "mmd mermaid")
#expr KindLines
; data
#expr Type("csv", "Table", "table", 1, "csv tsv")
#expr KindLines
#expr Type("json", "Json", "json", 1, "json jsonc")
#expr KindLines
#expr Type("yaml", "Yaml", "yaml", 1, "yaml yml")
#expr KindLines
#expr Type("toml", "Toml", "toml", 1, "toml")
#expr KindLines
#expr Type("xml", "Xml", "xml", 1, "xml")
#expr KindLines
#expr Type("log", "Log", "log", 1, "log")
#expr KindLines
#expr Type("sqlite", "Database", "database", 1, "sqlite sqlite3 db3")
#expr KindLines
; media and more
#expr Type("images", "Image", "image", 2, "png jpg jpeg gif webp bmp svg ico avif tif tiff tga pcx pbm pgm ppm pnm qoi")
#expr KindLines
; music and films (streamed by the media scheme, src-tauri/src/media.rs): the extensions of the Music and Videos viewers
#expr Type("audio", "Audio", "audio", 2, "mp3 m4a aac wav flac ogg oga opus weba aiff aif aifc m3u m3u8 pls xspf wpl cue")
#expr KindLines
#expr Type("video", "Video", "video", 2, "mp4 m4v mov webm mkv ogv")
#expr KindLines
#expr Type("fonts", "Font", "font", 2, "ttf otf ttc woff woff2")
#expr KindLines
#expr Type("3d", "Model", "model", 2, "stl obj 3mf gltf glb ply off")
#expr KindLines
#expr Type("subs", "Subtitles", "subtitles", 2, "srt vtt ass ssa sbv lrc")
#expr KindLines
#expr Type("vcf", "Contacts", "contacts", 2, "vcf")
#expr KindLines
; developer and system files (never programs or libraries: .exe, .dll and the like keep opening as Windows runs them)
#expr Type("mht", "WebArchive", "webarchive", 2, "mht mhtml")
#expr KindLines
#expr Type("diff", "Patch", "patch", 1, "diff patch")
#expr KindLines
#expr Type("evtx", "Events", "events", 1, "evtx")
#expr KindLines
#expr Type("cert", "Certificate", "certificate", 2, "cer crt der pem p7b p7c csr")
#expr KindLines
; photos the Images viewer shows through Windows (iPhone HEIC) or from their camera's preview (RAW), and 3D printing
#expr Type("photos", "Photo", "photo", 2, "heic heif hif cr2 cr3 nef nrw arw srf sr2 dng orf rw2 raf pef srw x3f")
#expr KindLines
#expr Type("gcode", "Gcode", "gcode", 2, "gcode gco g")
#expr KindLines
; ZIP archives at the foot of the third column, so each column has 11 kinds
#expr Type("zip", "Zip", "zip", 2, "zip 7z rar tar tgz gz tbz2 txz")
#expr KindLines
; presentations, notebooks, bank statements and e-invoices (signed Facturae; other invoices are .xml)
#expr Type("pptx", "Slides", "slides", 0, "pptx ppsx potx pptm odp")
#expr KindLines
#expr Type("ipynb", "Notebook", "notebook", 0, "ipynb")
#expr KindLines
#expr Type("bank", "Bank", "bank", 1, "ofx qfx qif")
#expr KindLines
#expr Type("xsig", "Invoice", "invoice", 1, "xsig")
#expr KindLines
; OpenDocument text, RTF and Word 97-2003 (the Word reader), Outlook messages and mailboxes, markup documents,
; Excel and LibreOffice workbooks and gettext translations (their icons are the Word, mail, text and table ones)
#expr Type("odt", "Document", "word", 0, "odt fodt rtf doc")
#expr KindLines
#expr Type("msg", "Outlook", "mail", 0, "msg oft emlx mbox")
#expr KindLines
#expr Type("markup", "Markup", "text", 0, "rst org adoc asciidoc tex bib")
#expr KindLines
#expr Type("xlsx", "Workbook", "table", 1, "xlsx xlsm xltx xls ods fods")
#expr KindLines
#expr Type("po", "Translation", "text", 1, "po pot")
#expr KindLines
; PDF thumbnails in File Explorer, with the PDF kind only (see the header); removed with it in [Code] (RemovePdfThumbs)
Root: HKA; Subkey: "Software\Classes\CLSID\{#ThumbClsid}"; ValueType: string; ValueName: ""; ValueData: "StellarVisor PDF thumbnails"; Flags: uninsdeletekey; Check: WantPdfThumbs
Root: HKA; Subkey: "Software\Classes\CLSID\{#ThumbClsid}\InprocServer32"; ValueType: string; ValueName: ""; ValueData: "{app}\{#ThumbsDll}"; Check: WantPdfThumbs
Root: HKA; Subkey: "Software\Classes\CLSID\{#ThumbClsid}\InprocServer32"; ValueType: string; ValueName: "ThreadingModel"; ValueData: "Apartment"; Check: WantPdfThumbs
Root: HKA; Subkey: "Software\Microsoft\Windows\CurrentVersion\Shell Extensions\Approved"; ValueType: string; ValueName: "{#ThumbClsid}"; ValueData: "StellarVisor PDF thumbnails"; Flags: uninsdeletevalue; Check: WantPdfThumbs
Root: HKA; Subkey: "Software\Classes\StellarVisor.Pdf\{#ThumbKey}"; ValueType: string; ValueName: ""; ValueData: "{#ThumbClsid}"; Check: WantPdfThumbs
Root: HKA; Subkey: "Software\Classes\.pdf\{#ThumbKey}"; ValueType: string; ValueName: ""; ValueData: "{#ThumbClsid}"; Check: WantPdfThumbs and PdfThumbsFree
Root: HKA; Subkey: "Software\Classes\SystemFileAssociations\.pdf\{#ThumbKey}"; ValueType: string; ValueName: ""; ValueData: "{#ThumbClsid}"; Check: WantPdfThumbs and PdfThumbsFree

[Run]
; (an all-users install runs elevated: the bootstrapper is checked and run from a copy in the install folder, where
; only administrators can write, never from the user's %TEMP%; see WebView2SetupTrusted)
Filename: "{code:WebView2Setup}"; Parameters: "/silent /install"; StatusMsg: "{cm:RunWebView}"; Check: NeedsWebView2 and WebView2SetupTrusted; Flags: waituntilterminated

[UninstallDelete]
Type: files; Name: "{app}\{#ThumbsDll}.*.old"
; the WebView2 bootstrapper's copy of an all-users install (normally deleted at the end of Setup)
Type: filesandordirs; Name: "{app}\webview2"
Type: dirifempty; Name: "{app}\icons"

[Code]
const
  WebView2Key = 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  WebView2Key32 = 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  HintColor = $C3AB9E;  { #9EABC3, the app's muted text (TColor is BGR) }
  { the kinds of files of [Registry], in its order: index N is the Nth word (or, in KindExts, the Nth '|' item) }
  KindCount = {#Kinds};
  KindIds = '{#Trim(KindIds)}';
  KindProgs = '{#Trim(KindProgs)}';
  KindIcons = '{#Trim(KindIcons)}';
  KindGroups = '{#Trim(KindGroups)}';
  KindExts = '{#KindExts}';
  { the page's three columns: their headings are the messages Group<name> }
  GroupNames = 'Docs Data More';
  { ticked on a first install (and by a silent one without /FILES) }
  DefaultKinds = 'pdf,docx,md';
  { ProgIDs of earlier installers that no kind uses any more, with their extensions: removed on install and uninstall }
  LegacyProg = 'StellarVisor.ModelObj';
  LegacyExts = '.obj';
  CapabilitiesKey = 'Software\{#AppName}\Capabilities';
  { the PDF thumbnail handler: the key Explorer reads under a type (IThumbnailProvider's IID), the class's approval }
  ThumbKey = 'ShellEx\{e357fccd-a995-4576-b01f-234630154e96}';
  ApprovedKey = 'Software\Microsoft\Windows\CurrentVersion\Shell Extensions\Approved';

var
  OptionsPage: TWizardPage;
  DesktopBox, RunBox: TNewCheckBox;
  KindBoxes: array of TNewCheckBox;
  WasDesktop: Boolean;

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

{ the Nth item (from 0) of a list separated by Sep }
function Item(const List, Sep: String; N: Integer): String;
var
  S: String;
  P: Integer;
begin
  S := List;
  while N > 0 do
  begin
    P := Pos(Sep, S);
    if P = 0 then
      S := ''
    else
      S := Copy(S, P + Length(Sep), Length(S));
    N := N - 1;
  end;
  P := Pos(Sep, S);
  if P > 0 then
    Result := Copy(S, 1, P - 1)
  else
    Result := S;
end;

function IsOurs(const ProgId: String): Boolean;
begin
  Result := Pos('STELLARVISOR.', Uppercase(ProgId)) = 1;
end;

{ An extension gets StellarVisor as its default only if it has none yet (or it is already ours): neither a default in
  HKCR (the merged view of the user's and the machine's classes) nor a choice the user made in Windows (UserChoice, or
  UserChoiceLatest on recent Windows 11), which is never replaced. }
function IsUnclaimed(Ext: String): Boolean;
var
  Key, V: String;
begin
  Result := True;
  Key := 'Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\' + Ext;
  if RegQueryStringValue(HKCU, Key + '\UserChoice', 'ProgId', V) then
    if (Trim(V) <> '') and not IsOurs(V) then
      Result := False;
  if Result and RegQueryStringValue(HKCU, Key + '\UserChoiceLatest\ProgId', 'ProgId', V) then
    if (Trim(V) <> '') and not IsOurs(V) then
      Result := False;
  if Result and RegQueryStringValue(HKCR, Ext, '', V) then
    if (Trim(V) <> '') and not IsOurs(V) then
      Result := False;
  if not Result then
    Log(Ext + ' already opens with ' + V + ': it stays its default, StellarVisor is only added to its Open with list.');
end;

{ What [Registry] writes for one ProgID, removed: its key, its entries in its extensions' OpenWithProgids and in
  Capabilities, and an extension's default if it is still this ProgID. Exts: '.md .markdown' }
procedure RemoveProgId(Root: Integer; const Prog, Exts: String);
var
  I: Integer;
  Ext, Key, V: String;
begin
  I := 0;
  Ext := Item(Exts, ' ', 0);
  while Ext <> '' do
  begin
    Key := 'Software\Classes\' + Ext;
    RegDeleteValue(Root, Key + '\OpenWithProgids', Prog);
    if RegQueryStringValue(Root, Key, '', V) and (CompareText(V, Prog) = 0) then
      RegDeleteValue(Root, Key, '');
    RegDeleteKeyIfEmpty(Root, Key + '\OpenWithProgids');
    RegDeleteKeyIfEmpty(Root, Key);
    if RegQueryStringValue(Root, CapabilitiesKey + '\FileAssociations', Ext, V) and (CompareText(V, Prog) = 0) then
      RegDeleteValue(Root, CapabilitiesKey + '\FileAssociations', Ext);
    I := I + 1;
    Ext := Item(Exts, ' ', I);
  end;
  RegDeleteKeyIncludingSubkeys(Root, 'Software\Classes\' + Prog);
end;

{ ---------- PDF thumbnails in File Explorer ---------- }

{ the class of the thumbnail handler ({#ThumbsDll} in the install folder) }
function ThumbClsid: String;
begin
  Result := '{' + '{#ThumbGuid}' + '}';
end;

{ the thumbnail handler a class key names (HKCR: the user's and the machine's merged), '' if none or empty }
function ThumbHandlerOf(const Key: String): String;
begin
  if not RegQueryStringValue(HKCR, Key + '\' + ThumbKey, '', Result) then
    Result := '';
  Result := Trim(Result);
end;

{ No other app's thumbnail handler on .pdf nor on SystemFileAssociations\.pdf (an empty value, as Windows leaves on
  .pdf, is none; StellarVisor's own is fine): only then does StellarVisor's go there. }
function PdfThumbsFree: Boolean;
var
  V: String;
begin
  V := ThumbHandlerOf('.pdf');
  Result := (V = '') or (CompareText(V, ThumbClsid) = 0);
  if Result then
  begin
    V := ThumbHandlerOf('SystemFileAssociations\.pdf');
    Result := (V = '') or (CompareText(V, ThumbClsid) = 0);
  end;
  if not Result then
    Log('PDFs already have a thumbnail handler (' + V + '): it stays, StellarVisor only adds its own to its ProgID.');
end;

{ the thumbnail key under Software\Classes\<Key>, if it names StellarVisor's class (another app's is left alone),
  and the keys that leaves empty }
procedure RemoveThumbKey(Root: Integer; const Key: String);
var
  K, V: String;
begin
  K := 'Software\Classes\' + Key;
  if RegQueryStringValue(Root, K + '\' + ThumbKey, '', V) and (CompareText(Trim(V), ThumbClsid) = 0) then
  begin
    RegDeleteValue(Root, K + '\' + ThumbKey, '');
    RegDeleteKeyIfEmpty(Root, K + '\' + ThumbKey);
    RegDeleteKeyIfEmpty(Root, K + '\ShellEx');
    RegDeleteKeyIfEmpty(Root, K);
  end;
end;

{ everything [Registry] writes for the PDF thumbnails (called before the PDF ProgID and .pdf are cleaned up) }
procedure RemovePdfThumbs(Root: Integer);
begin
  RemoveThumbKey(Root, '.pdf');
  RemoveThumbKey(Root, 'SystemFileAssociations\.pdf');
  RemoveThumbKey(Root, 'StellarVisor.Pdf');
  RegDeleteValue(Root, ApprovedKey, ThumbClsid);
  RegDeleteKeyIncludingSubkeys(Root, 'Software\Classes\CLSID\' + ThumbClsid);
end;

procedure RemoveKind(N: Integer);
begin
  if Item(KindIds, ' ', N) = 'pdf' then
    RemovePdfThumbs(ClassesRoot);
  RemoveProgId(ClassesRoot, 'StellarVisor.' + Item(KindProgs, ' ', N), Item(KindExts, '|', N));
end;

{ Everything [Registry] writes, removed by the uninstaller (the ProgIDs of earlier installers too) }
procedure RemoveFileTypes;
var
  Root, N: Integer;
begin
  Root := ClassesRoot;
  for N := 0 to KindCount - 1 do
    RemoveKind(N);
  RemoveProgId(Root, LegacyProg, LegacyExts);
  RegDeleteKeyIncludingSubkeys(Root, 'Software\Classes\Applications\{#AppExe}');
  RegDeleteValue(Root, 'Software\RegisteredApplications', '{#AppName}');
  RegDeleteKeyIncludingSubkeys(Root, CapabilitiesKey);
  RegDeleteKeyIfEmpty(Root, 'Software\{#AppName}');
end;

{ ---------- StellarVisor 1.12 to 1.14, installed by Tauri's own installers ---------- }

{ Before 1.15 StellarVisor came with Tauri's NSIS installer (for the current user, in %LOCALAPPDATA%\StellarVisor,
  uninstall entry HKCU\...\Uninstall\StellarVisor) or its MSI (for all users). Left beside this install it is a second
  StellarVisor in Settings > Apps, and uninstalling it later would delete the file types this one registers (they have
  the same names: StellarVisor.Markdown...) and put back the extensions' old defaults. So it is uninstalled first,
  silently, before anything of this install is written. The settings stay: they belong to the app's identifier, and
  neither uninstaller deletes them unless asked to. }
const
  UninstallRoot = 'Software\Microsoft\Windows\CurrentVersion\Uninstall';

function Unquoted(S: String): String;
begin
  S := Trim(S);
  if (Length(S) >= 2) and (S[1] = '"') and (S[Length(S)] = '"') then
    S := Copy(S, 2, Length(S) - 2);
  Result := S;
end;

procedure RemoveNsisInstall;
var
  Key, Uninst, Dir, Who, Ver: String;
  Code: Integer;
begin
  Key := UninstallRoot + '\{#AppName}';
  if not RegQueryStringValue(HKCU, Key, 'UninstallString', Uninst) then
    exit;
  if not RegQueryStringValue(HKCU, Key, 'Publisher', Who) then
    Who := '';
  if not RegQueryStringValue(HKCU, Key, 'DisplayVersion', Ver) then
    Ver := '?';
  Uninst := Unquoted(Uninst);
  Dir := RemoveBackslashUnlessRoot(ExtractFileDir(Uninst));
  { only that installer's own uninstaller: uninstall.exe in its folder, by this publisher }
  if (CompareText(Who, 'Esteban Arosemena') <> 0) or (CompareText(ExtractFileName(Uninst), 'uninstall.exe') <> 0) or
     (Dir = '') or not FileExists(Uninst) then
  begin
    Log('An uninstall entry named {#AppName} is not the old NSIS install: left as it is (' + Uninst + ').');
    exit;
  end;
  Log('Removing StellarVisor ' + Ver + ', installed by the old NSIS installer in ' + Dir);
  { /S: silent. _?= (last, unquoted): it runs where it is and is waited for (otherwise it copies itself away and
    returns at once). As the user who started Setup, never elevated: it lives in a folder that user can change. }
  Code := -1;
  if ExecAsOriginalUser(Uninst, '/S _?=' + Dir, Dir, SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0) then
  begin
    DeleteFile(Uninst);
    RemoveDir(Dir);
    Log('The old NSIS install is gone.');
  end
  else
    Log(Format('The old NSIS uninstaller did not finish (code %d): that install stays.', [Code]));
end;

{ the MSI (all users): only an all-users install, which has the rights, removes it; for a per-user one it stays (its
  file types are the machine's, this install's the user's: they don't meet) }
procedure RemoveMsiInstalls;
var
  Keys: TArrayOfString;
  I, Code: Integer;
  IsMsi: Cardinal;
  Key, Name, Who: String;
begin
  if not RegGetSubkeyNames(HKLM, UninstallRoot, Keys) then
    exit;
  for I := 0 to GetArrayLength(Keys) - 1 do
  begin
    Key := UninstallRoot + '\' + Keys[I];
    if (Copy(Keys[I], 1, 1) = '{') and RegQueryStringValue(HKLM, Key, 'DisplayName', Name) and (Name = '{#AppName}') and
       RegQueryStringValue(HKLM, Key, 'Publisher', Who) and (Who = 'Esteban Arosemena') and
       RegQueryDWordValue(HKLM, Key, 'WindowsInstaller', IsMsi) and (IsMsi = 1) then
    begin
      if IsAdminInstallMode then
      begin
        Log('Removing StellarVisor installed by the old MSI ' + Keys[I]);
        Code := -1;
        if not Exec(ExpandConstant('{sys}\msiexec.exe'), '/x ' + Keys[I] + ' /qn /norestart', '', SW_HIDE, ewWaitUntilTerminated, Code) or
           ((Code <> 0) and (Code <> 3010)) then
          Log(Format('The old MSI was not removed (code %d): it stays.', [Code]));
      end
      else
        Log('StellarVisor from the old MSI (' + Keys[I] + ') is installed for all users: it stays, a per-user install can''t remove it.');
    end;
  end;
end;

{ ---------- the options page ---------- }

{ 'pdf,docx,md' (also 'all' or 'none'): the kinds to tick }
procedure TickKinds(List: String);
var
  N: Integer;
begin
  StringChangeEx(List, ' ', '', True);
  List := ',' + Lowercase(List) + ',';
  for N := 0 to KindCount - 1 do
    KindBoxes[N].Checked := (List = ',all,') or (Pos(',' + Item(KindIds, ' ', N) + ',', List) > 0);
end;

{ the ticked kinds, as TickKinds takes them ('none' if there are none) }
function TickedKinds: String;
var
  N: Integer;
begin
  Result := '';
  for N := 0 to KindCount - 1 do
    if KindBoxes[N].Checked then
    begin
      if Result <> '' then Result := Result + ',';
      Result := Result + Item(KindIds, ' ', N);
    end;
  if Result = '' then Result := 'none';
end;

{ A previous install's choice; installers before the list had one switch for every kind (OpenFiles) }
function PreviousKinds: String;
begin
  Result := GetPreviousData('FileKinds', '');
  if Result = '' then
  begin
    Result := GetPreviousData('OpenFiles', '');
    { the old switch on keeps the kinds it could make default (plus PDF and Word, the new default); off (often flipped by its own hint text, a bug) gets the new default }
    if Result = '1' then
      Result := 'md,txt,log,json,yaml,toml,csv,epub,eml,sqlite,3d,pdf,docx'
    else
      Result := DefaultKinds;
  end;
end;

{ clicking a kind's icon or name ticks it, as on its box }
procedure KindClick(Sender: TObject);
var
  N: Integer;
begin
  N := TComponent(Sender).Tag;
  KindBoxes[N].Checked := not KindBoxes[N].Checked;
end;

function AddOption(const Caption: String; Checked: Boolean; var Top: Integer; Gap: Integer): TNewCheckBox;
begin
  Result := TNewCheckBox.Create(OptionsPage);
  Result.Parent := OptionsPage.Surface;
  Result.Left := 0;
  Result.Top := Top;
  Result.Width := OptionsPage.SurfaceWidth;
  Result.Height := ScaleY(19);
  Result.Caption := Caption;
  Result.Checked := Checked;
  Top := Top + Result.Height + Gap;
end;

function AddText(const Caption: String; Left, Top, Width: Integer; Muted: Boolean): TNewStaticText;
begin
  Result := TNewStaticText.Create(OptionsPage);
  Result.Parent := OptionsPage.Surface;
  Result.AutoSize := False;
  Result.WordWrap := True;
  Result.Left := Left;
  Result.Top := Top;
  Result.Width := Width;
  Result.Caption := Caption;
  if Muted then
  begin
    Result.StyleElements := Result.StyleElements - [seFont];
    Result.Font.Color := HintColor;
  end;
  Result.AdjustHeight;
end;

{ one kind in its column: [box] [icon] Name, the extensions as a tooltip }
procedure AddKind(N, Left, Top, Width, RowHeight: Integer);
var
  Box: TNewCheckBox;
  Icon: TBitmapImage;
  Name: TNewStaticText;
  Exts, IconFile: String;
begin
  Exts := Item(KindExts, '|', N);
  Box := TNewCheckBox.Create(OptionsPage);
  Box.Parent := OptionsPage.Surface;
  Box.Left := Left;
  Box.Width := ScaleX(17);
  Box.Height := ScaleY(17);
  if Box.Height > RowHeight then Box.Height := RowHeight;
  Box.Top := Top + (RowHeight - Box.Height) div 2;
  Box.Caption := '';
  Box.Hint := Exts;
  Box.ShowHint := True;
  KindBoxes[N] := Box;

  Icon := TBitmapImage.Create(OptionsPage);
  Icon.Left := Left + ScaleX(21);
  Icon.Width := ScaleX(16);
  Icon.Height := ScaleY(16);
  Icon.Top := Top + (RowHeight - Icon.Height) div 2;
  Icon.BackColor := clNone;
  Icon.Hint := Exts;
  Icon.ShowHint := True;
  Icon.Tag := N;
  Icon.OnClick := @KindClick;
  IconFile := Item(KindIcons, ' ', N) + '.ico';
  try
    ExtractTemporaryFile(IconFile);
    InitializeBitmapImageFromIcon(Icon, ExpandConstant('{tmp}\') + IconFile, clNone, [16, 20, 24, 32, 40, 48, 64]);
  except
    Log('No icon for the options page: ' + IconFile);
  end;
  Icon.Parent := OptionsPage.Surface;

  Name := TNewStaticText.Create(OptionsPage);
  Name.Parent := OptionsPage.Surface;
  Name.AutoSize := False;
  Name.WordWrap := False;
  Name.Left := Icon.Left + ScaleX(16) + ScaleX(7);
  Name.Width := Left + Width - Name.Left - ScaleX(4);
  Name.Caption := CustomMessage('Kind' + Item(KindProgs, ' ', N));
  Name.AdjustHeight;
  Name.Top := Top + (RowHeight - Name.Height) div 2;
  Name.Hint := Exts;
  Name.ShowHint := True;
  Name.Tag := N;
  Name.OnClick := @KindClick;
end;

{ the page's columns: documents and data 35 % of the width each, media and more the rest; the longest names fit in
  every language (at 100 %: "Diagrammes (Mermaid)" and "Bancos de dados SQLite", 127 px where 132 and 133 fit;
  "Photos (HEIC, RAW)", 106 where 108 fit). The extensions are in each kind's tooltip, so names stay short }
function ColLeft(G: Integer): Integer;
begin
  case G of
    0: Result := 0;
    1: Result := OptionsPage.SurfaceWidth * 35 div 100;
  else
    Result := OptionsPage.SurfaceWidth * 70 div 100;
  end;
end;

function ColWidth(G: Integer): Integer;
begin
  if G >= 2 then
    Result := OptionsPage.SurfaceWidth - ColLeft(G)
  else
    Result := ColLeft(G + 1) - ColLeft(G);
end;

procedure CreateOptionsPage;
var
  Top, RowHeight, N, G, MaxRows, Room: Integer;
  Rows: array [0..2] of Integer;
  Heading: TNewStaticText;
begin
  OptionsPage := CreateCustomPage(wpSelectDir, CustomMessage('OptionsTitle'), CustomMessage('OptionsDesc'));
  Top := ScaleY(4);
  { the desktop shortcut is off by default (on again if it is there from a previous install) }
  DesktopBox := AddOption(CustomMessage('OptDesktop'), WasDesktop, Top, ScaleY(8));

  { the kinds of files, in three columns (documents, data, media and more), ticked as before (PreviousKinds) }
  Heading := AddText(CustomMessage('OptFiles'), 0, Top, OptionsPage.SurfaceWidth, False);
  Top := Top + Heading.Height + ScaleY(1);
  Heading := AddText(CustomMessage('OptFilesHint'), 0, Top, OptionsPage.SurfaceWidth, True);
  Top := Top + Heading.Height + ScaleY(4);
  for G := 0 to 2 do
    Heading := AddText(CustomMessage('Group' + Item(GroupNames, ' ', G)), ColLeft(G), Top, ColWidth(G) - ScaleX(8), True);
  Top := Top + Heading.Height + ScaleY(2);
  { rows of 21 px, closer together (down to 15: the box's glyph and a little air) as the room runs out. 38 kinds, 13 at
    most a column (13, 13 and 12), under a hint of three lines (French, Portuguese, Japanese, Russian; lines of 16 px)
    get rows of about 16 px and end at about 306 px of the page's 309 at 100 % (the modern wizard at 120 %), and the
    same at any scale; with 14 in one column the rows would be at the 15 px floor }
  MaxRows := 0;
  for G := 0 to 2 do
    Rows[G] := 0;
  for N := 0 to KindCount - 1 do
  begin
    G := StrToInt(Item(KindGroups, ' ', N));
    Rows[G] := Rows[G] + 1;
    if Rows[G] > MaxRows then MaxRows := Rows[G];
  end;
  RowHeight := ScaleY(21);
  Room := OptionsPage.SurfaceHeight - Top - ScaleY(4) - ScaleY(19);
  if RowHeight * MaxRows > Room then
    RowHeight := Room div MaxRows;
  if RowHeight < ScaleY(15) then
    RowHeight := ScaleY(15);
  SetArrayLength(KindBoxes, KindCount);
  for G := 0 to 2 do
    Rows[G] := 0;
  for N := 0 to KindCount - 1 do
  begin
    G := StrToInt(Item(KindGroups, ' ', N));
    AddKind(N, ColLeft(G), Top + Rows[G] * RowHeight, ColWidth(G), RowHeight);
    Rows[G] := Rows[G] + 1;
  end;
  TickKinds(PreviousKinds);
  Top := Top + MaxRows * RowHeight + ScaleY(4);

  { it opens at the end of a normal (not silent) install }
  RunBox := AddOption(CustomMessage('OptRun'), not WizardSilent, Top, 0);
end;

{ /OPTIONS=desktop,run and /FILES=pdf,docx,md set the options from the command line (silent installs) }
procedure ApplyCommandLine;
var
  Opts: String;
begin
  Opts := ExpandConstant('{param:OPTIONS|?}');
  if Opts <> '?' then
  begin
    Opts := ',' + Lowercase(Opts) + ',';
    DesktopBox.Checked := Pos(',desktop,', Opts) > 0;
    RunBox.Checked := Pos(',run,', Opts) > 0;
  end;
  Opts := ExpandConstant('{param:FILES|?}');
  if Opts <> '?' then
    TickKinds(Opts);
  Log('Files that open with StellarVisor: ' + TickedKinds);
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
  SetPreviousData(PreviousDataKey, 'FileKinds', TickedKinds);
end;

function WantDesktopIcon: Boolean;
begin
  Result := DesktopBox.Checked;
end;

{ kind N (the order of [Registry]) is ticked: it is registered }
function WantKind(N: Integer): Boolean;
begin
  Result := KindBoxes[N].Checked;
end;

{ the PDF kind is ticked: PDFs get their thumbnails in File Explorer }
function WantPdfThumbs: Boolean;
var
  N: Integer;
begin
  Result := False;
  for N := 0 to KindCount - 1 do
    if Item(KindIds, ' ', N) = 'pdf' then
      Result := KindBoxes[N].Checked;
end;

{ the ready page is skipped, so the options page is the last step before installing: say so on the button }
procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = OptionsPage.ID then
    WizardForm.NextButton.Caption := SetupMessage(msgButtonInstall);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code, N: Integer;
  Dll, Old: String;
begin
  if CurStep = ssInstall then
  begin
    { a StellarVisor 1.12-1.14 from Tauri's installers goes first (see above), before its uninstaller could touch what
      this install writes }
    RemoveNsisInstall;
    RemoveMsiInstalls;
    { File Explorer's thumbnail process may hold the old thumbnail handler loaded: a loaded DLL can't be replaced but
      can be renamed, so it steps aside and the new one is copied in its place (a silent update would stop otherwise).
      Copies set aside by earlier updates go now, or with the uninstall. }
    DelTree(ExpandConstant('{app}\{#ThumbsDll}.*.old'), False, True, False);
    Dll := ExpandConstant('{app}\{#ThumbsDll}');
    if FileExists(Dll) then
    begin
      Old := Dll + '.' + GetDateTimeString('yyyymmddhhnnsszzz', #0, #0) + '.old';
      if RenameFile(Dll, Old) then
        DeleteFile(Old);
    end;
  end
  else if CurStep = ssPostInstall then
  begin
    { an unticked kind gets nothing: what an earlier install wrote for it goes (and the ProgIDs no kind uses now) }
    for N := 0 to KindCount - 1 do
      if not KindBoxes[N].Checked then
        RemoveKind(N);
    RemoveProgId(ClassesRoot, LegacyProg, LegacyExts);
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
    { the installer of an update the app downloaded and never installed, and the updater's copy of the program, in the
      user's temporary folder (src-tauri/src/update.rs update_dir): nothing there is of use without StellarVisor }
    DelTree(AddBackslash(GetTempDir) + 'StellarVisor-update', True, True, True);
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
