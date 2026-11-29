//! StellarVisor's PDF thumbnails in Windows File Explorer.
//!
//! An in-process COM server with one class, a thumbnail handler (IInitializeWithStream + IThumbnailProvider). Explorer
//! runs it in its thumbnail surrogate (dllhost.exe, process isolation is left on), hands it the file as a stream and
//! asks for a bitmap of at most `cx` pixels a side. The first page is drawn by Windows' own PDF renderer
//! (Windows.Data.Pdf, part of Windows 10 and 11) on white, as PNG; WIC decodes it into a 32-bit top-down DIB.
//!
//! It must never take its host down: every entry point catches panics, failures (an encrypted or broken PDF, a page
//! of no size, a file over 256 MB) are returned as error HRESULTs, so Explorer shows the file's icon instead. The PDF
//! is read on Explorer's thread, then rendered on a thread of its own in the multithreaded apartment (the renderer's
//! completion and its stream calls then never need the caller's single-threaded apartment), and the caller waits at
//! most 20 seconds for it. The DLL stays loaded while any object, server lock or rendering thread is alive.
#![cfg(windows)]
#![allow(non_snake_case)]

use std::cell::RefCell;
use std::ffi::c_void;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::time::Duration;

use windows::core::{implement, Error, IUnknown, Interface, Result, GUID, HRESULT};
use windows::Data::Pdf::{PdfDocument, PdfPageRenderOptions};
use windows::Storage::Streams::{IRandomAccessStream, InMemoryRandomAccessStream};
use windows::Win32::Foundation::{
    BOOL, CLASS_E_CLASSNOTAVAILABLE, CLASS_E_NOAGGREGATION, E_FAIL, E_INVALIDARG, E_OUTOFMEMORY, E_POINTER,
    E_UNEXPECTED, HANDLE, S_FALSE, S_OK,
};
use windows::Win32::Graphics::Gdi::{
    CreateDIBSection, DeleteObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP, HDC,
};
use windows::Win32::Graphics::Imaging::{
    CLSID_WICImagingFactory, GUID_WICPixelFormat32bppBGRA, IWICImagingFactory, IWICPalette,
    WICBitmapDitherTypeNone, WICBitmapPaletteTypeCustom, WICDecodeMetadataCacheOnDemand,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, IClassFactory, IClassFactory_Impl, IStream,
    CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
};
use windows::Win32::System::WinRT::{
    CreateRandomAccessStreamOverStream, CreateStreamOverRandomAccessStream, BSOS_DEFAULT,
};
use windows::Win32::UI::Shell::PropertiesSystem::{IInitializeWithStream, IInitializeWithStream_Impl};
use windows::Win32::UI::Shell::{
    IThumbnailProvider, IThumbnailProvider_Impl, SHCreateMemStream, WTSAT_RGB, WTSAT_UNKNOWN, WTS_ALPHATYPE,
};

/// The handler's class. packaging/StellarVisor.iss registers the same value (#define ThumbClsid): change both or none.
const CLSID_PDF_THUMBNAILS: GUID = GUID::from_u128(0xeca95906_5cc6_4fe0_a488_eaeeb78b66c9);

/// Larger PDFs get no thumbnail (the whole file is read into memory first).
const MAX_PDF_BYTES: usize = 256 * 1024 * 1024;
/// The largest side drawn, whatever Explorer asks for (it asks for 256 or so, up to 2560 at high DPI).
const MAX_SIDE: u32 = 2560;
/// How long Explorer's thread waits for the page.
const RENDER_TIMEOUT: Duration = Duration::from_secs(20);
/// HRESULT_FROM_WIN32(ERROR_TIMEOUT)
const E_TIMEOUT: HRESULT = HRESULT(0x8007_05B4_u32 as i32);

/// Objects (class factories, handlers) and rendering threads alive; while it is not 0 the DLL must stay loaded.
static ACTIVE: AtomicUsize = AtomicUsize::new(0);
/// IClassFactory::LockServer(TRUE) calls not yet undone.
static LOCKS: AtomicUsize = AtomicUsize::new(0);
/// set when a render thread was left running after its timeout: from then on the DLL is never unloaded
static ABANDONED: AtomicBool = AtomicBool::new(false);

/// Counts in ACTIVE for as long as it lives.
struct Active;

impl Active {
    fn new() -> Self {
        ACTIVE.fetch_add(1, Ordering::SeqCst);
        Active
    }
}

impl Drop for Active {
    fn drop(&mut self) {
        ACTIVE.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Runs `f`, turning a panic into E_UNEXPECTED: no unwinding ever crosses into COM.
fn guarded<T>(f: impl FnOnce() -> Result<T>) -> Result<T> {
    match catch_unwind(AssertUnwindSafe(f)) {
        Ok(result) => result,
        Err(_) => Err(Error::from(E_UNEXPECTED)),
    }
}

// ---------- the exported functions ----------

#[no_mangle]
pub unsafe extern "system" fn DllGetClassObject(rclsid: *const GUID, riid: *const GUID, ppv: *mut *mut c_void) -> HRESULT {
    catch_unwind(AssertUnwindSafe(|| unsafe { get_class_object(rclsid, riid, ppv) })).unwrap_or(E_UNEXPECTED)
}

unsafe fn get_class_object(rclsid: *const GUID, riid: *const GUID, ppv: *mut *mut c_void) -> HRESULT {
    if ppv.is_null() {
        return E_POINTER;
    }
    *ppv = std::ptr::null_mut();
    if rclsid.is_null() || riid.is_null() {
        return E_POINTER;
    }
    if *rclsid != CLSID_PDF_THUMBNAILS {
        return CLASS_E_CLASSNOTAVAILABLE;
    }
    let factory: IClassFactory = Factory { _active: Active::new() }.into();
    factory.query(riid, ppv)
}

#[no_mangle]
pub extern "system" fn DllCanUnloadNow() -> HRESULT {
    // once a render thread has been left behind (timed out), the DLL stays loaded for the life of the thumbnail process:
    // that thread's last instructions still run inside it after its count drops
    if ACTIVE.load(Ordering::SeqCst) == 0 && LOCKS.load(Ordering::SeqCst) == 0 && !ABANDONED.load(Ordering::SeqCst) {
        S_OK
    } else {
        S_FALSE
    }
}

// ---------- the class factory ----------

#[implement(IClassFactory)]
struct Factory {
    _active: Active,
}

impl IClassFactory_Impl for Factory_Impl {
    fn CreateInstance(&self, punkouter: Option<&IUnknown>, riid: *const GUID, ppvobject: *mut *mut c_void) -> Result<()> {
        guarded(|| unsafe {
            if ppvobject.is_null() {
                return Err(E_POINTER.into());
            }
            *ppvobject = std::ptr::null_mut();
            if riid.is_null() {
                return Err(E_POINTER.into());
            }
            if punkouter.is_some() {
                return Err(CLASS_E_NOAGGREGATION.into());
            }
            let handler: IUnknown = Thumbnailer { stream: RefCell::new(None), _active: Active::new() }.into();
            handler.query(riid, ppvobject).ok()
        })
    }

    fn LockServer(&self, flock: BOOL) -> Result<()> {
        guarded(|| {
            if flock.0 != 0 {
                LOCKS.fetch_add(1, Ordering::SeqCst);
            } else {
                // never below 0, whatever a caller does
                let _ = LOCKS.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1));
            }
            Ok(())
        })
    }
}

// ---------- the thumbnail handler ----------

/// Apartment-threaded (ThreadingModel=Apartment): COM calls it on one thread only, so a RefCell is enough.
#[implement(IInitializeWithStream, IThumbnailProvider)]
struct Thumbnailer {
    stream: RefCell<Option<IStream>>,
    _active: Active,
}

impl IInitializeWithStream_Impl for Thumbnailer_Impl {
    fn Initialize(&self, pstream: Option<&IStream>, _grfmode: u32) -> Result<()> {
        guarded(|| {
            let stream = pstream.ok_or_else(|| Error::from(E_INVALIDARG))?;
            let mut slot = self.stream.try_borrow_mut().map_err(|_| Error::from(E_UNEXPECTED))?;
            if slot.is_some() {
                // initialised once only
                return Err(E_UNEXPECTED.into());
            }
            *slot = Some(stream.clone());
            Ok(())
        })
    }
}

impl IThumbnailProvider_Impl for Thumbnailer_Impl {
    fn GetThumbnail(&self, cx: u32, phbmp: *mut HBITMAP, pdwalpha: *mut WTS_ALPHATYPE) -> Result<()> {
        guarded(|| unsafe {
            if phbmp.is_null() || pdwalpha.is_null() {
                return Err(E_POINTER.into());
            }
            *phbmp = HBITMAP::default();
            *pdwalpha = WTSAT_UNKNOWN;
            if cx == 0 {
                return Err(E_INVALIDARG.into());
            }
            let stream = self.stream.try_borrow().map_err(|_| Error::from(E_UNEXPECTED))?.clone();
            let stream = stream.ok_or_else(|| Error::from(E_UNEXPECTED))?;
            let pdf = read_all(&stream)?;
            drop(stream);
            let page = render_on_own_thread(pdf, cx.min(MAX_SIDE))?;
            *phbmp = to_dib(&page)?;
            // drawn on white: opaque
            *pdwalpha = WTSAT_RGB;
            Ok(())
        })
    }
}

/// The whole stream (from its current position, where Explorer leaves it at the start), up to MAX_PDF_BYTES.
unsafe fn read_all(stream: &IStream) -> Result<Vec<u8>> {
    let mut pdf = Vec::new();
    let mut chunk = vec![0u8; 1 << 20];
    loop {
        let mut read = 0u32;
        let hr = stream.Read(chunk.as_mut_ptr() as *mut c_void, chunk.len() as u32, Some(&mut read as *mut u32));
        hr.ok()?;
        let read = (read as usize).min(chunk.len());
        if read == 0 {
            break;
        }
        if pdf.len() + read > MAX_PDF_BYTES {
            return Err(E_OUTOFMEMORY.into());
        }
        pdf.extend_from_slice(&chunk[..read]);
    }
    if pdf.is_empty() {
        return Err(E_FAIL.into());
    }
    Ok(pdf)
}

/// A drawn page: 32-bit BGRA rows, top to bottom, `width * 4` bytes each.
struct Pixels {
    width: u32,
    height: u32,
    bgra: Vec<u8>,
}

/// Draws the first page on a thread of its own, in the multithreaded apartment, and waits at most RENDER_TIMEOUT. A
/// thread that takes longer is left to finish by itself (its Active keeps the DLL loaded until it does).
fn render_on_own_thread(pdf: Vec<u8>, side: u32) -> Result<Pixels> {
    let (tx, rx) = mpsc::sync_channel::<std::result::Result<Pixels, HRESULT>>(1);
    let active = Active::new();
    let worker = std::thread::Builder::new()
        .name("stellarvisor-pdf-thumbnail".into())
        .spawn(move || {
            let _active = active;
            let result = catch_unwind(AssertUnwindSafe(|| render_in_mta(&pdf, side))).unwrap_or(Err(E_UNEXPECTED));
            drop(pdf);
            let _ = tx.send(result);
        })
        .map_err(|_| Error::from(E_OUTOFMEMORY))?;
    match rx.recv_timeout(RENDER_TIMEOUT) {
        Ok(result) => {
            // it has sent its result: only its return is left
            let _ = worker.join();
            result.map_err(Error::from)
        }
        Err(mpsc::RecvTimeoutError::Timeout) => {
            ABANDONED.store(true, Ordering::SeqCst);
            Err(E_TIMEOUT.into())
        }
        Err(mpsc::RecvTimeoutError::Disconnected) => Err(E_UNEXPECTED.into()),
    }
}

fn render_in_mta(pdf: &[u8], side: u32) -> std::result::Result<Pixels, HRESULT> {
    unsafe {
        let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
        if hr.is_err() {
            return Err(hr);
        }
        // every COM object is released inside render, before the apartment is left
        let result = render(pdf, side).map_err(|e| e.code());
        CoUninitialize();
        result
    }
}

/// The first page of `pdf`, fitted into `side` x `side` with its proportions, on white.
fn render(pdf: &[u8], side: u32) -> Result<Pixels> {
    unsafe {
        let memory = SHCreateMemStream(Some(pdf)).ok_or_else(|| Error::from(E_OUTOFMEMORY))?;
        let input: IRandomAccessStream = CreateRandomAccessStreamOverStream(&memory, BSOS_DEFAULT)?;
        // an encrypted or broken PDF fails here
        let document: PdfDocument = PdfDocument::LoadFromStreamAsync(&input)?.get()?;
        if document.PageCount()? == 0 {
            return Err(E_FAIL.into());
        }
        let page = document.GetPage(0)?;
        // in DIPs, with the page's rotation applied
        let size = page.Size()?;
        let (w, h) = (size.Width, size.Height);
        if !(w.is_finite() && h.is_finite() && w > 0.0 && h > 0.0) {
            return Err(E_FAIL.into());
        }
        let scale = side as f32 / w.max(h);
        let width = ((w * scale).round() as u32).clamp(1, side);
        let height = ((h * scale).round() as u32).clamp(1, side);

        let options = PdfPageRenderOptions::new()?;
        options.SetDestinationWidth(width)?;
        options.SetDestinationHeight(height)?;
        options.SetBackgroundColor(windows::UI::Color { A: 255, R: 255, G: 255, B: 255 })?;
        // PNG, the renderer's default format
        let png = InMemoryRandomAccessStream::new()?;
        page.RenderWithOptionsToStreamAsync(&png, &options)?.get()?;
        png.Seek(0)?;
        let png_stream: IStream = CreateStreamOverRandomAccessStream(&png)?;
        decode(&png_stream)
    }
}

/// The PNG, as 32-bit BGRA rows (alpha set opaque).
unsafe fn decode(png: &IStream) -> Result<Pixels> {
    let wic: IWICImagingFactory = CoCreateInstance(&CLSID_WICImagingFactory, None::<&IUnknown>, CLSCTX_INPROC_SERVER)?;
    let decoder = wic.CreateDecoderFromStream(png, std::ptr::null(), WICDecodeMetadataCacheOnDemand)?;
    let frame = decoder.GetFrame(0)?;
    let converter = wic.CreateFormatConverter()?;
    converter.Initialize(
        &frame,
        &GUID_WICPixelFormat32bppBGRA,
        WICBitmapDitherTypeNone,
        None::<&IWICPalette>,
        0.0,
        WICBitmapPaletteTypeCustom,
    )?;
    let (mut width, mut height) = (0u32, 0u32);
    converter.GetSize(&mut width, &mut height)?;
    if width == 0 || height == 0 || width > MAX_SIDE || height > MAX_SIDE {
        return Err(E_FAIL.into());
    }
    let stride = width * 4;
    let mut bgra = vec![0u8; stride as usize * height as usize];
    converter.CopyPixels(std::ptr::null(), stride, &mut bgra)?;
    for pixel in bgra.chunks_exact_mut(4) {
        pixel[3] = 255;
    }
    Ok(Pixels { width, height, bgra })
}

/// A top-down 32-bit DIB section holding `page`; the caller (Explorer) owns it.
unsafe fn to_dib(page: &Pixels) -> Result<HBITMAP> {
    let expected = page.width as usize * 4 * page.height as usize;
    if page.width == 0 || page.height == 0 || page.bgra.len() != expected {
        return Err(E_FAIL.into());
    }
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: page.width as i32,
            // negative: rows top to bottom
            biHeight: -(page.height as i32),
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bits: *mut c_void = std::ptr::null_mut();
    let bitmap = CreateDIBSection(HDC::default(), &info, DIB_RGB_COLORS, &mut bits, HANDLE::default(), 0)?;
    if bitmap.is_invalid() || bits.is_null() {
        if !bitmap.is_invalid() {
            let _ = DeleteObject(bitmap);
        }
        return Err(E_OUTOFMEMORY.into());
    }
    // 32-bit rows need no padding: the DIB is exactly width * 4 * height bytes
    std::ptr::copy_nonoverlapping(page.bgra.as_ptr(), bits as *mut u8, expected);
    Ok(bitmap)
}
