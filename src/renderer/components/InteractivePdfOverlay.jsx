import React, { useState, useEffect, useRef, useCallback } from 'react';

function sanitizeWinAnsi(text) {
  return String(text ?? '')
    .replace(/\t/g, '  ')
    .replace(/[^\x20-\x7E\xA0-\xFF\r\n]/g, ' ');
}

function extractFieldValue(entry) {
  if (entry && typeof entry === 'object') {
    return String(entry.value ?? '');
  }
  return entry !== null && entry !== undefined ? String(entry) : '';
}

function extractFieldColor(entry, fallback = '#0038a8') {
  if (entry && typeof entry === 'object' && entry.color) {
    return entry.color;
  }
  return fallback;
}

function InteractivePdfPage({
  pdfDoc,
  pageNum,
  zoomScale,
  fields,
  highlights,
  inputValues,
  selectedColor,
  isHighlighterMode,
  onInputChange,
  onAddHighlight,
  onRemoveHighlight,
}) {
  const canvasRef = useRef(null);
  const overlayRef = useRef(null);
  const renderTaskRef = useRef(null);

  const [baseSize, setBaseSize] = useState({ width: 612, height: 792 });
  const [viewportSize, setViewportSize] = useState({
    width: Math.round(612 * zoomScale),
    height: Math.round(792 * zoomScale),
  });

  const [isDrawing, setIsDrawing] = useState(false);
  const [startPt, setStartPt] = useState({ x: 0, y: 0 });
  const [draftBox, setDraftBox] = useState(null);

  useEffect(() => {
    let cancelled = false;

    const render = async () => {
      if (!pdfDoc || !canvasRef.current) return;
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled) return;

        const baseVp = page.getViewport({ scale: 1.0 });
        const vp = page.getViewport({ scale: zoomScale });

        setBaseSize({ width: baseVp.width, height: baseVp.height });
        setViewportSize({ width: vp.width, height: vp.height });

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        canvas.width = vp.width;
        canvas.height = vp.height;

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch (_) {}
        }

        const task = page.render({ canvasContext: ctx, viewport: vp });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err) {
        if (err?.name !== 'RenderingCancelledException') {
          console.error(`Error rendering page ${pageNum}:`, err);
        }
      }
    };

    render();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch (_) {}
      }
    };
  }, [pdfDoc, pageNum, zoomScale]);

  const getBoxStyle = (box) => {
    if (box.unit === 'percent') {
      return {
        left: `${box.x}%`,
        top: `${box.y}%`,
        width: `${box.width}%`,
        height: `${box.height}%`,
      };
    }
    const x = parseFloat(box.x) || 0;
    const y = parseFloat(box.y) || 0;
    const w = parseFloat(box.width) || 0;
    const h = parseFloat(box.height) || 0;
    return {
      left: `${(x / baseSize.width) * 100}%`,
      top: `${(y / baseSize.height) * 100}%`,
      width: `${(w / baseSize.width) * 100}%`,
      height: `${(h / baseSize.height) * 100}%`,
    };
  };

  const getPointInBaseCoords = (clientX, clientY) => {
    const rect = overlayRef.current.getBoundingClientRect();
    const rx = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const ry = Math.max(0, Math.min(rect.height, clientY - rect.top));
    return {
      x: (rx / rect.width) * baseSize.width,
      y: (ry / rect.height) * baseSize.height,
    };
  };

  const handleMouseDown = (e) => {
    if (!isHighlighterMode || !overlayRef.current) return;
    if (e.target.closest('button')) return;
    const pt = getPointInBaseCoords(e.clientX, e.clientY);
    setIsDrawing(true);
    setStartPt(pt);
    setDraftBox({ x: pt.x, y: pt.y, width: 0, height: 0 });
  };

  const handleMouseMove = (e) => {
    if (!isDrawing || !isHighlighterMode || !overlayRef.current) return;
    const curr = getPointInBaseCoords(e.clientX, e.clientY);
    setDraftBox({
      x: Math.min(startPt.x, curr.x),
      y: Math.min(startPt.y, curr.y),
      width: Math.abs(curr.x - startPt.x),
      height: Math.abs(curr.y - startPt.y),
    });
  };

  const handleMouseUp = () => {
    if (isDrawing && draftBox && draftBox.width > 6 && draftBox.height > 5) {
      onAddHighlight({
        id: `hl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        page: pageNum,
        x: Math.round(draftBox.x * 100) / 100,
        y: Math.round(draftBox.y * 100) / 100,
        width: Math.round(draftBox.width * 100) / 100,
        height: Math.round(draftBox.height * 100) / 100,
        unit: 'pt',
      });
    }
    setIsDrawing(false);
    setDraftBox(null);
  };

  const pageFields = fields.filter((f) => Number(f.page) === pageNum);
  const pageHighlights = highlights.filter((h) => Number(h.page) === pageNum);

  return (
    <div
      className="relative mb-6 shadow-2xl bg-white rounded-lg overflow-hidden border border-slate-700/40 select-none mx-auto"
      style={{ width: `${viewportSize.width}px`, height: `${viewportSize.height}px` }}
    >
      <canvas ref={canvasRef} className="block" />

      {/* Capa interactiva */}
      <div
        ref={overlayRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className={`absolute inset-0 z-10 ${isHighlighterMode ? 'cursor-crosshair' : ''}`}
      >
        {/* Resaltados */}
        {pageHighlights.map((hl) => (
          <div
            key={hl.id}
            style={getBoxStyle(hl)}
            onClick={(e) => {
              if (isHighlighterMode) {
                e.stopPropagation();
                onRemoveHighlight(hl.id);
              }
            }}
            title={isHighlighterMode ? 'Clic para quitar resaltado' : undefined}
            className={`absolute bg-yellow-300/45 border border-yellow-500/35 rounded-xs group ${
              isHighlighterMode ? 'pointer-events-auto cursor-pointer hover:bg-rose-400/45' : 'pointer-events-none'
            }`}
          >
            {isHighlighterMode && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveHighlight(hl.id);
                }}
                className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow"
                title="Quitar resaltado"
              >
                ×
              </button>
            )}
          </div>
        ))}

        {isDrawing && draftBox && (
          <div
            style={getBoxStyle({ ...draftBox, unit: 'pt' })}
            className="absolute bg-yellow-300/40 border border-dashed border-amber-500 pointer-events-none"
          />
        )}

        {/* Campos de texto */}
        {pageFields.map((field) => {
          const key = field.name || field.id;
          const rawEntry = inputValues[key] ?? (field.id && inputValues[field.id]) ?? (field.name && inputValues[field.name]);
          const value = extractFieldValue(rawEntry);
          const color = extractFieldColor(rawEntry, selectedColor);
          const fieldHeight = parseFloat(field.height) || 20;
          const fontSize =
            fieldHeight < 30
              ? Math.min(13, Math.max(9.5, fieldHeight * 0.48 * zoomScale))
              : Math.min(15, Math.max(11, 11 * zoomScale));

          return (
            <textarea
              key={field.id || key}
              value={value}
              onChange={(e) => onInputChange(field, e.target.value)}
              placeholder={field.name ? '' : 'Escribe aquí...'}
              style={{
                ...getBoxStyle(field),
                color,
                fontSize: `${fontSize}px`,
                lineHeight: 1.25,
              }}
              className={`absolute z-20 rounded px-1 py-0.5 outline-none transition-colors resize-none overflow-y-auto whitespace-pre-wrap break-words ${
                isHighlighterMode
                  ? 'pointer-events-none opacity-75 bg-amber-500/10 border border-amber-500/30'
                  : value.trim()
                  ? 'bg-blue-500/5 border border-blue-500/35 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20'
                  : 'bg-amber-500/10 border border-amber-500/45 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20'
              }`}
            />
          );
        })}
      </div>
    </div>
  );
}

/**
 * Componente Overlay para contestar PDFs interactivos de Sapius.
 * Sin alert()/window.confirm() para evitar falsos bloqueos por window.blur.
 */
export default function InteractivePdfOverlay({ materialId, serverUrl, onClose, onAccountBlocked }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [material, setMaterial] = useState(null);
  const [fields, setFields] = useState([]);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [numPages, setNumPages] = useState(0);

  const [zoomScale, setZoomScale] = useState(1.25);
  const [isHighlighterMode, setIsHighlighterMode] = useState(false);
  const [selectedColor, setSelectedColor] = useState('#0038a8');
  const [highlights, setHighlights] = useState([]);
  const [inputValues, setInputValues] = useState({});

  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [toast, setToast] = useState(null); // { text, type: 'success' | 'error' | 'warning' }
  const [confirmModal, setConfirmModal] = useState(null); // 'clear-highlights' | 'unsaved-close' | null

  // Security / Anti-plagiarism
  const [isBlurred, setIsBlurred] = useState(false);
  const [strikeCount, setStrikeCount] = useState(0);
  const [maxStrikes, setMaxStrikes] = useState(100);

  const pdfBytesRef = useRef(null);

  const showToast = useCallback((text, type = 'success') => {
    setToast({ text, type });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, []);

  const loadMaterialAndPdf = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      setPdfDoc(null);
      pdfBytesRef.current = null;

      const res = await window.sapiusAPI.apiGet(`/electron/material-pdfs/${materialId}/show`);
      if (res?.is_blocked) {
        onAccountBlocked?.();
        return;
      }
      if (!res || !res.success || !res.data?.material) {
        throw new Error(res?.message || 'No se pudo cargar la configuración del PDF interactivo.');
      }

      const mat = res.data.material;
      const resp = res.data.respuesta;

      let parsedFields = mat.fields_config;
      if (typeof parsedFields === 'string') {
        try {
          parsedFields = JSON.parse(parsedFields);
        } catch (_) {
          parsedFields = [];
        }
      }

      setMaterial(mat);
      setFields(Array.isArray(parsedFields) ? parsedFields : []);

      let rawAnswers = resp?.respuestas || {};
      if (typeof rawAnswers === 'string') {
        try {
          rawAnswers = JSON.parse(rawAnswers);
        } catch (_) {
          rawAnswers = {};
        }
      }

      if (rawAnswers && typeof rawAnswers === 'object' && ('inputs' in rawAnswers || 'highlights' in rawAnswers)) {
        setInputValues(rawAnswers.inputs || {});
        setHighlights(Array.isArray(rawAnswers.highlights) ? rawAnswers.highlights : []);
        setSelectedColor(rawAnswers.color || '#0038a8');
      } else {
        setInputValues(rawAnswers && typeof rawAnswers === 'object' ? rawAnswers : {});
        setHighlights([]);
      }
      setHasUnsavedChanges(false);

      const pdfUrl = `${serverUrl}/api/electron/material-pdfs/${materialId}/download-raw?stream=1`;
      const response = await fetch(pdfUrl);
      if (!response.ok) {
        if (response.status === 403) {
          const errData = await response.json().catch(() => ({}));
          if (errData?.is_blocked) {
            onAccountBlocked?.();
            return;
          }
          throw new Error(errData?.message || 'No tienes permiso para ver este PDF.');
        }
        throw new Error(`Error al descargar el documento (HTTP ${response.status}).`);
      }

      const arrayBuffer = await response.arrayBuffer();
      pdfBytesRef.current = new Uint8Array(arrayBuffer.slice(0));

      const doc = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      setPdfDoc(doc);
      setNumPages(doc.numPages || 0);
    } catch (err) {
      console.error('Error loading interactive PDF:', err);
      setLoadError(err?.message || 'Ocurrió un error al cargar el PDF interactivo.');
    } finally {
      setLoading(false);
    }
  }, [materialId, serverUrl, onAccountBlocked]);

  useEffect(() => {
    loadMaterialAndPdf();
  }, [loadMaterialAndPdf]);

  // Anti-Plagiarism Security Listeners
  useEffect(() => {
    const handleBlur = () => setIsBlurred(true);
    const handleFocus = () => setIsBlurred(false);

    const isEditableTarget = (target) => {
      if (!target || typeof target.tagName !== 'string') return false;
      const tag = target.tagName.toUpperCase();
      return tag === 'INPUT' || tag === 'TEXTAREA' || Boolean(target.isContentEditable);
    };

    const handleCopy = (e) => {
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
      triggerStrike('Copiado de contenido bloqueado.', 'Copy');
    };

    const handleCut = (e) => {
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
      triggerStrike('Corte de contenido bloqueado.', 'Cut');
    };

    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    document.addEventListener('copy', handleCopy);
    document.addEventListener('cut', handleCut);

    return () => {
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('copy', handleCopy);
      document.removeEventListener('cut', handleCut);
    };
  }, []);

  const triggerStrike = async (reason, action = 'Restricted Key / Modifier') => {
    let nextStrikes = strikeCount;
    let nextMaxStrikes = maxStrikes;
    let isBlocked = false;

    if (window.sapiusAPI) {
      const res = await window.sapiusAPI.apiPost('/register-strike', {
        action,
        details: `Interactive PDF Mode - ${reason}`,
      });
      const payload = res?.data || res;
      if (payload) {
        if (typeof payload.strikes === 'number') nextStrikes = payload.strikes;
        if (typeof payload.max_strikes === 'number') nextMaxStrikes = payload.max_strikes;
        isBlocked = Boolean(
          res?.is_blocked || payload.is_blocked || payload.blocked || payload.status === 'blocked',
        );
      }
    }

    setStrikeCount(nextStrikes);
    setMaxStrikes(nextMaxStrikes);

    if (isBlocked || nextStrikes >= nextMaxStrikes) {
      onAccountBlocked ? onAccountBlocked() : onClose();
      return;
    }

    showToast(`Advertencia (${nextStrikes}/${nextMaxStrikes}): ${reason}`, 'warning');
  };

  const handleInputChange = (field, value) => {
    const key = field.name || field.id;
    setInputValues((prev) => ({
      ...prev,
      [key]: {
        value,
        color: selectedColor,
      },
    }));
    setHasUnsavedChanges(true);
  };

  const handleAddHighlight = (newHl) => {
    setHighlights((prev) => [...prev, newHl]);
    setHasUnsavedChanges(true);
  };

  const handleRemoveHighlight = (id) => {
    setHighlights((prev) => prev.filter((h) => h.id !== id));
    setHasUnsavedChanges(true);
  };

  const handleSaveAnswers = async (silent = false) => {
    try {
      setSaving(true);
      const payload = {
        inputs: inputValues,
        highlights,
        color: selectedColor,
      };

      const res = await window.sapiusAPI.apiPost(`/electron/material-pdfs/${materialId}/save-answers`, {
        respuestas: payload,
      });

      if (res?.is_blocked) {
        onAccountBlocked?.();
        return false;
      }

      if (res && res.success) {
        setHasUnsavedChanges(false);
        if (!silent) showToast('✓ Respuestas guardadas correctamente.', 'success');
        return true;
      } else {
        if (!silent) showToast(res?.message || 'Error al guardar respuestas.', 'error');
        return false;
      }
    } catch (err) {
      console.error(err);
      if (!silent) showToast('Error de conexión al guardar respuestas.', 'error');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadResolved = async () => {
    if (!material?.allow_download) {
      showToast('La descarga de este documento no está habilitada.', 'warning');
      return;
    }
    try {
      setDownloading(true);
      await handleSaveAnswers(true);

      let existingPdfBytes = pdfBytesRef.current;
      if (!existingPdfBytes) {
        const pdfUrl = `${serverUrl}/api/electron/material-pdfs/${materialId}/download-raw`;
        const response = await fetch(pdfUrl);
        if (!response.ok) {
          if (response.status === 403) {
            const errData = await response.json().catch(() => ({}));
            if (errData?.is_blocked) {
              onAccountBlocked?.();
              return;
            }
            showToast(errData?.message || 'No tienes permiso para descargar este PDF.', 'error');
            return;
          }
          throw new Error(`HTTP ${response.status}`);
        }
        existingPdfBytes = new Uint8Array(await response.arrayBuffer());
      }

      const { PDFDocument, rgb, StandardFonts } = window.PDFLib;
      const pdfDocLib = await PDFDocument.load(existingPdfBytes);
      const helveticaFont = await pdfDocLib.embedFont(StandardFonts.Helvetica);
      const pages = pdfDocLib.getPages();

      const hexToRgb = (hex) => {
        if (!hex) return { r: 0, g: 0, b: 0 };
        const fullHex = hex.replace(/^#?([a-f\d])([a-f\d])([a-f\d])$/i, (m, r, g, b) => r + r + g + g + b + b);
        const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(fullHex);
        return result
          ? {
              r: parseInt(result[1], 16) / 255,
              g: parseInt(result[2], 16) / 255,
              b: parseInt(result[3], 16) / 255,
            }
          : { r: 0, g: 0, b: 0 };
      };

      const getWrappedLines = (textStr, font, fontSize, maxWidth) => {
        const clean = sanitizeWinAnsi(textStr);
        const rawParagraphs = clean.split(/\r?\n/);
        const resultLines = [];

        rawParagraphs.forEach((para) => {
          if (!para.trim()) {
            resultLines.push('');
            return;
          }
          const words = para.split(' ');
          let currentLine = '';

          words.forEach((word) => {
            const testLine = currentLine ? `${currentLine} ${word}` : word;
            let testWidth = 0;
            try {
              testWidth = font.widthOfTextAtSize(testLine, fontSize);
            } catch (_) {
              testWidth = testLine.length * (fontSize * 0.5);
            }
            if (testWidth <= maxWidth || !currentLine) {
              currentLine = testLine;
            } else {
              resultLines.push(currentLine);
              currentLine = word;
            }
          });
          if (currentLine) resultLines.push(currentLine);
        });

        return resultLines;
      };

      highlights.forEach((hl) => {
        const pageIndex = Number(hl.page) - 1;
        if (pageIndex < 0 || pageIndex >= pages.length) return;
        const page = pages[pageIndex];
        const pw = page.getWidth();
        const ph = page.getHeight();

        const x = hl.unit === 'percent' ? (parseFloat(hl.x) / 100) * pw : parseFloat(hl.x);
        const y = hl.unit === 'percent' ? (parseFloat(hl.y) / 100) * ph : parseFloat(hl.y);
        const w = hl.unit === 'percent' ? (parseFloat(hl.width) / 100) * pw : parseFloat(hl.width);
        const h = hl.unit === 'percent' ? (parseFloat(hl.height) / 100) * ph : parseFloat(hl.height);

        page.drawRectangle({
          x,
          y: ph - (y + h),
          width: w,
          height: h,
          color: rgb(1.0, 1.0, 0.0),
          opacity: 0.35,
        });
      });

      fields.forEach((field) => {
        const key = field.name || field.id;
        const ans = inputValues[key] ?? (field.id && inputValues[field.id]) ?? (field.name && inputValues[field.name]);
        const text = extractFieldValue(ans);
        if (!text.trim()) return;

        const pageIndex = Number(field.page) - 1;
        if (pageIndex < 0 || pageIndex >= pages.length) return;
        const page = pages[pageIndex];
        const pw = page.getWidth();
        const ph = page.getHeight();

        const fx = field.unit === 'percent' ? (parseFloat(field.x) / 100) * pw : parseFloat(field.x);
        const fy = field.unit === 'percent' ? (parseFloat(field.y) / 100) * ph : parseFloat(field.y);
        const fw = field.unit === 'percent' ? (parseFloat(field.width) / 100) * pw : parseFloat(field.width);
        const fh = field.unit === 'percent' ? (parseFloat(field.height) / 100) * ph : parseFloat(field.height);

        const pdfFontSize = fh < 30 ? Math.min(12, Math.max(8.5, fh * 0.48)) : 10;
        const lineHeight = pdfFontSize * 1.25;
        const color = hexToRgb(extractFieldColor(ans, selectedColor));

        const lines = getWrappedLines(text, helveticaFont, pdfFontSize, Math.max(20, fw - 6));

        lines.forEach((line, index) => {
          const lineY = ph - (fy + pdfFontSize + 3 + index * lineHeight);
          if (lineY < 0) return;
          page.drawText(line, {
            x: fx + 3,
            y: lineY,
            size: pdfFontSize,
            font: helveticaFont,
            color: rgb(color.r, color.g, color.b),
          });
        });
      });

      const pdfBytes = await pdfDocLib.save();
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${(material.titulo || 'material').replace(/[\\/:*?"<>|]/g, '_')}_resuelto.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      showToast('📥 PDF resuelto descargado.', 'success');
    } catch (err) {
      console.error(err);
      showToast('Error al compilar y descargar el PDF.', 'error');
    } finally {
      setDownloading(false);
    }
  };

  const handleRequestClose = () => {
    if (hasUnsavedChanges) {
      setConfirmModal('unsaved-close');
    } else {
      onClose();
    }
  };

  const answeredCount = fields.filter((f) => {
    const key = f.name || f.id;
    const raw = inputValues[key] ?? (f.id && inputValues[f.id]) ?? (f.name && inputValues[f.name]);
    return extractFieldValue(raw).trim().length > 0;
  }).length;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950/95 overflow-hidden text-white">
      {/* Header bar */}
      <header className="flex flex-wrap justify-between items-center gap-3 py-3.5 px-6 border-b border-white/10 bg-slate-900/90 select-none shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={handleRequestClose}
            className="py-1.5 px-3.5 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/20 text-white border border-white/15 cursor-pointer shrink-0 flex items-center gap-1.5 transition-colors"
            title="Regresar a la clase"
          >
            <span>←</span>
            <span>Volver a la clase</span>
          </button>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-white truncate">
              {material?.titulo || 'Cargando material...'}
            </h2>
          <div className="flex items-center gap-2 text-[11px] text-slate-400 font-medium mt-0.5">
            <span className="uppercase tracking-wider font-bold text-amber-400">PDF Interactivo</span>
            {!loading && !loadError && (
              <>
                <span>•</span>
                <span>{numPages} {numPages === 1 ? 'página' : 'páginas'}</span>
                {fields.length > 0 && (
                  <>
                    <span>•</span>
                    <span className="text-blue-300 font-semibold">
                      {answeredCount}/{fields.length} campos
                    </span>
                  </>
                )}
                {hasUnsavedChanges && (
                  <>
                    <span>•</span>
                    <span className="text-amber-300 font-semibold">Sin guardar</span>
                  </>
                )}
              </>
            )}
          </div>
          </div>
        </div>

        {/* Tools bar */}
        {!loading && !loadError && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-slate-950/60 border border-white/10 rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setIsHighlighterMode(false)}
                className={`py-1.5 px-3 rounded-md text-xs font-bold transition cursor-pointer ${
                  !isHighlighterMode ? 'bg-blue-600 text-white shadow' : 'text-slate-300 hover:text-white'
                }`}
              >
                ✍️ Escribir
              </button>
              <button
                type="button"
                onClick={() => setIsHighlighterMode(true)}
                className={`py-1.5 px-3 rounded-md text-xs font-bold transition cursor-pointer ${
                  isHighlighterMode ? 'bg-amber-400 text-slate-950 font-extrabold shadow' : 'text-slate-300 hover:text-white'
                }`}
              >
                🖍️ Marcatextos
              </button>
            </div>

            {/* Selector de tinta */}
            <div className="flex items-center gap-1.5 bg-slate-950/60 border border-white/10 rounded-lg px-2.5 py-1.5">
              <span className="text-[10px] text-slate-400 font-bold uppercase hidden sm:inline">Tinta:</span>
              <button
                type="button"
                onClick={() => setSelectedColor('#0038a8')}
                title="Azul Tinta"
                className={`w-4 h-4 rounded-full cursor-pointer border-2 transition-transform ${
                  selectedColor === '#0038a8' ? 'border-white scale-115 ring-2 ring-blue-400/50' : 'border-white/30'
                }`}
                style={{ backgroundColor: '#0038a8' }}
              />
              <button
                type="button"
                onClick={() => setSelectedColor('#000000')}
                title="Negro"
                className={`w-4 h-4 rounded-full cursor-pointer border-2 transition-transform ${
                  selectedColor === '#000000' ? 'border-white scale-115 ring-2 ring-slate-400/50' : 'border-white/30'
                }`}
                style={{ backgroundColor: '#000000' }}
              />
            </div>

            {highlights.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmModal('clear-highlights')}
                className="py-1.5 px-3 rounded-lg text-xs font-bold bg-white/5 text-rose-400 hover:bg-rose-500/15 border border-white/10 cursor-pointer"
              >
                🧹 Limpiar ({highlights.length})
              </button>
            )}

            <div className="flex items-center border border-white/10 rounded-lg overflow-hidden shrink-0 bg-slate-950/60">
              <button
                type="button"
                onClick={() => setZoomScale((s) => Math.max(0.7, Number((s - 0.15).toFixed(2))))}
                className="py-1.5 px-2.5 hover:bg-white/10 text-white font-bold text-xs cursor-pointer"
                title="Alejar"
              >
                −
              </button>
              <span className="px-2 text-[11px] font-mono font-bold text-slate-300">
                {Math.round(zoomScale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoomScale((s) => Math.min(2.4, Number((s + 0.15).toFixed(2))))}
                className="py-1.5 px-2.5 hover:bg-white/10 text-white font-bold text-xs border-l border-white/10 cursor-pointer"
                title="Acercar"
              >
                +
              </button>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveAnswers(false)}
              className="py-1.5 px-4 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white shadow-lg cursor-pointer"
            >
              {saving ? 'Guardando...' : '💾 Guardar'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                const ok = await handleSaveAnswers(true);
                if (ok) onClose();
              }}
              className="py-1.5 px-3.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white shadow-lg cursor-pointer"
              title="Guardar respuestas y regresar al curso"
            >
              ✓ Guardar y volver
            </button>
            {Boolean(material?.allow_download) && (
              <button
                type="button"
                disabled={downloading}
                onClick={handleDownloadResolved}
                className="py-1.5 px-4 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white shadow-lg cursor-pointer"
              >
                {downloading ? 'Generando...' : '📥 Descargar Resuelto'}
              </button>
            )}
            <button
              type="button"
              onClick={handleRequestClose}
              className="py-1.5 px-3 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white cursor-pointer border border-white/10"
            >
              ✕ Cerrar
            </button>
          </div>
        )}

        {(loading || loadError) && (
          <div className="w-1" />
        )}
      </header>

      {/* Toast interno */}
      {toast && (
        <div className="fixed top-20 right-6 z-50">
          <div
            className={`px-4 py-2.5 rounded-xl text-xs font-bold shadow-2xl border backdrop-blur-md ${
              toast.type === 'success'
                ? 'bg-emerald-600/95 border-emerald-400/40 text-white'
                : toast.type === 'warning'
                ? 'bg-amber-500/95 border-amber-300/40 text-slate-950'
                : 'bg-rose-600/95 border-rose-400/40 text-white'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* Main content scrollarea */}
      <main className="grow overflow-auto p-6 flex flex-col items-center bg-[#070b14]">
        {loading ? (
          <div className="my-auto text-center text-slate-400 text-xs sm:text-sm">
            <div className="w-8 h-8 border-2 border-white/10 border-t-blue-500 rounded-full animate-spin mx-auto mb-3"></div>
            Cargando material interactivo...
          </div>
        ) : loadError ? (
          <div className="my-auto bg-slate-900 border border-rose-500/30 rounded-2xl p-6 max-w-md text-center space-y-4">
            <span className="text-3xl block">⚠️</span>
            <h3 className="text-sm font-bold text-white">No se pudo abrir el PDF</h3>
            <p className="text-xs text-slate-400">{loadError}</p>
            <div className="flex justify-center gap-2">
              <button
                type="button"
                onClick={loadMaterialAndPdf}
                className="py-2 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer"
              >
                Reintentar
              </button>
              <button
                type="button"
                onClick={onClose}
                className="py-2 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Volver
              </button>
            </div>
          </div>
        ) : (
          <div
            className={`w-full flex flex-col items-center transition-all duration-300 select-none ${
              isBlurred ? 'blur-3xl opacity-5 pointer-events-none' : 'blur-none opacity-100 pointer-events-auto'
            }`}
          >
            {Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNum) => (
              <InteractivePdfPage
                key={pageNum}
                pdfDoc={pdfDoc}
                pageNum={pageNum}
                zoomScale={zoomScale}
                fields={fields}
                highlights={highlights}
                inputValues={inputValues}
                selectedColor={selectedColor}
                isHighlighterMode={isHighlighterMode}
                onInputChange={handleInputChange}
                onAddHighlight={handleAddHighlight}
                onRemoveHighlight={handleRemoveHighlight}
              />
            ))}
          </div>
        )}
      </main>

      {/* Modal de confirmación interno (sin window.confirm) */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-white/10 rounded-2xl p-6 max-w-sm w-full shadow-2xl space-y-4">
            <h3 className="text-sm font-bold text-white">
              {confirmModal === 'clear-highlights' ? '¿Limpiar todos los resaltados?' : 'Tienes cambios sin guardar'}
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {confirmModal === 'clear-highlights'
                ? 'Esta acción eliminará todos los marcatextos que dibujaste en este documento.'
                : '¿Deseas guardar tus respuestas antes de salir del PDF interactivo?'}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="py-2 px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              {confirmModal === 'clear-highlights' ? (
                <button
                  type="button"
                  onClick={() => {
                    setHighlights([]);
                    setHasUnsavedChanges(true);
                    setConfirmModal(null);
                  }}
                  className="py-2 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                >
                  Sí, limpiar
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmModal(null);
                      onClose();
                    }}
                    className="py-2 px-3.5 rounded-xl bg-rose-600/80 hover:bg-rose-600 text-white text-xs font-bold cursor-pointer"
                  >
                    Salir sin guardar
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setConfirmModal(null);
                      await handleSaveAnswers(true);
                      onClose();
                    }}
                    className="py-2 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer"
                  >
                    Guardar y salir
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Blurred background security notification */}
      {isBlurred && !loading && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 pointer-events-none">
          <div className="bg-slate-900 border border-red-500/25 p-6 rounded-2xl max-w-md text-center shadow-2xl">
            <span className="text-4xl block mb-3 animate-pulse">🔒</span>
            <h3 className="text-white font-bold text-sm sm:text-base">Documento Protegido</h3>
            <p className="text-xs text-slate-400 mt-2">
              Haz clic dentro de la ventana de la aplicación para volver a enfocar y mostrar el contenido del PDF interactivo.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
