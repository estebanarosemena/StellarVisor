// StellarVisor · iPhone photos (HEIC/HEIF), decoded by Windows itself. No HEIF or HEVC decoder is shipped with the
// app: the Windows Imaging Component (WIC) uses Microsoft's own codecs, "HEIF Image Extensions" (free, in the
// Microsoft Store and already on most Windows 11 PCs) and, for the HEVC pictures most phones take, "HEVC Video
// Extensions". The interface (js/photo.js) sends the file's bytes and gets back a JPEG of the picture, as the codec
// decodes it; the EXIF, the rotation and the mirroring are read from the file by the interface itself.
//
// The answer: "SVPH", the width and the height (u32, little-endian), 4 bytes kept at zero, then the JPEG.
// The errors the interface turns into sentences: "no_heif" (Windows has no HEIF decoder), "no_codec:<hresult>" (the
// container was read but its picture could not be decoded: usually HEVC Video Extensions are missing, or the file is
// damaged), "too_big", "too_wide" (over 65535 pixels on a side, a JPEG's limit), "bad_image", "unsupported" (not Windows), "wic:<hresult>" (anything else).

/// The biggest picture decoded (pixels): 300 megapixels, far over any phone's, and about 900 MB while it is converted.
#[cfg(windows)]
const MAX_PIXELS: u64 = 300_000_000;

#[tauri::command]
pub async fn photo_decode(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("bad_body".into());
    };
    let data = data.clone();
    tauri::async_runtime::spawn_blocking(move || decode(&data))
        .await
        .map_err(|e| e.to_string())?
        .map(tauri::ipc::Response::new)
}

#[cfg(not(windows))]
fn decode(_: &[u8]) -> Result<Vec<u8>, String> {
    Err("unsupported".into())
}

#[cfg(windows)]
fn decode(bytes: &[u8]) -> Result<Vec<u8>, String> {
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};
    /* COM for this thread (a blocking thread of the runtime); undone only if this call did it */
    struct Com(bool);
    impl Drop for Com {
        fn drop(&mut self) {
            if self.0 {
                unsafe { CoUninitialize() }
            }
        }
    }
    let _com = Com(unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok());
    unsafe { wic(bytes) }
}

#[cfg(windows)]
unsafe fn wic(bytes: &[u8]) -> Result<Vec<u8>, String> {
    use windows::core::HRESULT;
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::Graphics::Imaging::*;
    use windows::Win32::System::Com::StructuredStorage::{CreateStreamOnHGlobal, IPropertyBag2};
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER, STREAM_SEEK_END, STREAM_SEEK_SET};

    /* WINCODEC_ERR_COMPONENTNOTFOUND: no decoder for this container on this PC */
    const NOT_FOUND: HRESULT = HRESULT(0x88982F50u32 as i32);
    let fail = |e: windows::core::Error| format!("wic:{:08x}", e.code().0 as u32);
    let codec = |e: windows::core::Error| format!("no_codec:{:08x}", e.code().0 as u32);

    /* the stream is written in one call, whose length is a u32: a file of 4 GB or more is refused, not cut short */
    if bytes.len() > u32::MAX as usize {
        return Err("too_big".into());
    }
    let factory: IWICImagingFactory = CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER).map_err(fail)?;
    /* the bytes as a stream in memory (also a photo inside an archive or an e-mail, which has no path) */
    let input = CreateStreamOnHGlobal(HGLOBAL::default(), true).map_err(fail)?;
    let mut written = 0u32;
    input.Write(bytes.as_ptr() as *const _, bytes.len() as u32, Some(&mut written as *mut u32)).ok().map_err(fail)?;
    input.Seek(0, STREAM_SEEK_SET, None).map_err(fail)?;
    let decoder = factory
        .CreateDecoderFromStream(&input, std::ptr::null(), WICDecodeMetadataCacheOnDemand)
        .map_err(|e| if e.code() == NOT_FOUND { "no_heif".to_string() } else { codec(e) })?;
    let frame = decoder.GetFrame(0).map_err(codec)?;
    let (mut w, mut h) = (0u32, 0u32);
    frame.GetSize(&mut w, &mut h).map_err(codec)?;
    if w == 0 || h == 0 {
        return Err("bad_image".into());
    }
    if (w as u64) * (h as u64) > MAX_PIXELS {
        return Err("too_big".into());
    }
    /* a JPEG holds at most 65535 pixels on a side: a wider picture would fail in the encoder, not in the codec */
    if w > 65535 || h > 65535 {
        return Err("too_wide".into());
    }
    /* 8-bit BGR, what the JPEG encoder takes (a 10-bit HDR photo is brought down to it by WIC) */
    let conv = factory.CreateFormatConverter().map_err(fail)?;
    conv.Initialize(&frame, &GUID_WICPixelFormat24bppBGR, WICBitmapDitherTypeNone, None, 0.0, WICBitmapPaletteTypeCustom).map_err(codec)?;

    let out = CreateStreamOnHGlobal(HGLOBAL::default(), true).map_err(fail)?;
    let encoder = factory.CreateEncoder(&GUID_ContainerFormatJpeg, std::ptr::null()).map_err(fail)?;
    encoder.Initialize(&out, WICBitmapEncoderNoCache).map_err(fail)?;
    let mut fe: Option<IWICBitmapFrameEncode> = None;
    let mut bag: Option<IPropertyBag2> = None;
    encoder.CreateNewFrame(&mut fe, &mut bag).map_err(fail)?;
    let fe = fe.ok_or_else(|| "wic:frame".to_string())?;
    /* (the encoder's own quality, 0.9: the picture is shown and zoomed into; an edited copy is saved from it) */
    fe.Initialize(bag.as_ref()).map_err(fail)?;
    fe.SetSize(w, h).map_err(fail)?;
    let mut fmt = GUID_WICPixelFormat24bppBGR;
    fe.SetPixelFormat(&mut fmt).map_err(fail)?;
    /* the picture is decoded here: a missing HEVC decoder fails now */
    fe.WriteSource(&conv, std::ptr::null()).map_err(codec)?;
    fe.Commit().map_err(codec)?;
    encoder.Commit().map_err(fail)?;

    let mut end = 0u64;
    out.Seek(0, STREAM_SEEK_END, Some(&mut end as *mut u64)).map_err(fail)?;
    out.Seek(0, STREAM_SEEK_SET, None).map_err(fail)?;
    if end == 0 || end > u32::MAX as u64 {
        return Err("bad_image".into());
    }
    let mut buf = vec![0u8; 16 + end as usize];
    buf[0..4].copy_from_slice(b"SVPH");
    buf[4..8].copy_from_slice(&w.to_le_bytes());
    buf[8..12].copy_from_slice(&h.to_le_bytes());
    let mut read = 0u32;
    out.Read(buf[16..].as_mut_ptr() as *mut _, end as u32, Some(&mut read as *mut u32)).ok().map_err(fail)?;
    buf.truncate(16 + read as usize);
    Ok(buf)
}
