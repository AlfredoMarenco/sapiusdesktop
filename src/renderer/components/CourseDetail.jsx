import React, { useState, useEffect, useRef } from 'react';
import InteractiveTutorial from './InteractiveTutorial';

/**
 * Convierte URLs estándar de YouTube, Shorts, YouTu.be o Vimeo a URLs embebibles aptas para iframe.
 * Homologado con resources/js/lib/utils.ts de Sapius 2 Web.
 */
function getEmbedVideoUrl(url) {
  if (!url) return '';
  const trimmed = String(url).trim();

  const shortYt = trimmed.match(/^https?:\/\/youtu\.be\/([a-zA-Z0-9_-]+)/);
  if (shortYt) return `https://www.youtube.com/embed/${shortYt[1]}`;

  const standardYt = trimmed.match(/^https?:\/\/(?:www\.)?youtube\.com\/watch\?(?:.*&)?v=([a-zA-Z0-9_-]+)/);
  if (standardYt) return `https://www.youtube.com/embed/${standardYt[1]}`;

  const shortsYt = trimmed.match(/^https?:\/\/(?:www\.)?youtube\.com\/shorts\/([a-zA-Z0-9_-]+)/);
  if (shortsYt) return `https://www.youtube.com/embed/${shortsYt[1]}`;

  const vimeoMatch = trimmed.match(/^https?:\/\/(?:www\.)?vimeo\.com\/(\d+)/);
  if (vimeoMatch) return `https://player.vimeo.com/video/${vimeoMatch[1]}`;

  return trimmed;
}

function isEmbeddableExternalVideo(url) {
  if (!url) return false;
  const trimmed = String(url).trim().toLowerCase();
  return (
    trimmed.includes('youtube.com') ||
    trimmed.includes('youtu.be') ||
    trimmed.includes('vimeo.com') ||
    trimmed.includes('player.vimeo.com') ||
    trimmed.includes('/embed/')
  );
}

/**
 * CourseDetail
 * Vista homologada con Sapius 2 Web (Detail.tsx y Lesson.tsx).
 * - Sin lección activa: Muestra el Banner Hero del curso con tarjeta de progreso y el Plan de Estudios en acordeón limpio.
 * - Con lección activa: Muestra el Aula Virtual con distribución 70/30 (Reproductor de Video 16:9 + Barra de Título/Completado + Pestañas de Resumen/Material/Exámenes/PDF Interactivo/Tarea a la izquierda, y Sidebar Sticky con el Contenido del Curso a la derecha).
 */
export default function CourseDetail({
  selectedCourse,
  loadingSyllabus,
  activeLesson,
  activeLessonId,
  loadingLesson,
  lessonCompleted,
  homeworkStatus,
  submittingHomework,
  homeworkText,
  uploadedFile,
  expandedModules,
  serverUrl,
  onBackToCourses,
  onCloseLesson,
  onSelectLesson,
  onToggleCompletion,
  onFileChange,
  onHomeworkSubmit,
  onToggleModule,
  onLaunchExam,
  canvasRef,
  pdfPageNum,
  pdfPageCount,
  onPrevPdfPage,
  onNextPdfPage,
  pdfDoc,
  onGoToPdfPage,
  onLaunchInteractivePdf,
  onDownloadInteractivePdfRaw,
  onAccountBlocked,
  onNavigateTab
}) {
  const [opinionPending, setOpinionPending] = useState(false);
  const [opinionSubmitting, setOpinionSubmitting] = useState(false);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [opinionMsg, setOpinionMsg] = useState('');

  const [pdfOutline, setPdfOutline] = useState([]);
  const [showOutline, setShowOutline] = useState(false);
  const [isLessonContentExpanded, setIsLessonContentExpanded] = useState(false);
  const [isCourseDescExpanded, setIsCourseDescExpanded] = useState(false);
  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState('content'); // 'content' | 'files' | 'quizzes' | 'interactive_pdfs' | 'homework'

  const [animatingClass, setAnimatingClass] = useState('');
  const [twoPagesMode, setTwoPagesMode] = useState(false);
  const [pdfScaleLocal, setPdfScaleLocal] = useState(1.35);

  const canvasLeftRef = useRef(null);
  const canvasRightRef = useRef(null);
  const viewerContainerRef = useRef(null);

  const pdfRenderTaskLeft = useRef(null);
  const pdfRenderTaskRight = useRef(null);

  useEffect(() => {
    if (selectedCourse && selectedCourse.globalProgress >= 90) {
      checkOpinion();
    }
  }, [selectedCourse]);

  // Al cambiar de lección activa, seleccionar la pestaña más apropiada y expandir su módulo en el sidebar
  useEffect(() => {
    if (!activeLesson) return;
    setIsLessonContentExpanded(false);

    const hasVideo = Boolean(activeLesson.video || activeLesson.videoext);
    const hasPdf = Boolean(activeLessonId === 0 || (activeLesson.leccion && activeLesson.leccion.archivo_pdf));

    if (activeLessonId === 0 || (!hasVideo && hasPdf)) {
      setActiveWorkspaceTab('files');
    } else {
      setActiveWorkspaceTab('content');
    }

    // Asegurar que el módulo al que pertenece la clase activa esté expandido en el sidebar derecho
    if (selectedCourse?.curso_programado?.curso?.lecciones && activeLessonId) {
      const parentMod = selectedCourse.curso_programado.curso.lecciones.find(
        (m) => m.id === activeLessonId || (m.clases && m.clases.some((c) => c.id === activeLessonId))
      );
      if (parentMod && !expandedModules?.[parentMod.id]) {
        onToggleModule?.(parentMod.id);
      }
    }
  }, [activeLessonId, activeLesson]);

  useEffect(() => {
    if (pdfDoc) {
      pdfDoc
        .getOutline()
        .then((outline) => {
          setPdfOutline(outline || []);
        })
        .catch((err) => {
          console.error('Error loading PDF outline:', err);
          setPdfOutline([]);
        });
    } else {
      setPdfOutline([]);
      setShowOutline(false);
    }
  }, [pdfDoc]);

  const renderPageOnCanvas = async (pageNum, canvasElement, renderTaskRef) => {
    if (!pdfDoc || !canvasElement) return;
    try {
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: pdfScaleLocal });
      const context = canvasElement.getContext('2d');
      canvasElement.height = viewport.height;
      canvasElement.width = viewport.width;

      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
      }

      const renderContext = {
        canvasContext: context,
        viewport: viewport
      };
      const renderTask = page.render(renderContext);
      renderTaskRef.current = renderTask;
      await renderTask.promise;
    } catch (err) {
      if (err.name !== 'RenderingCancelledException') {
        console.error('Render error page ' + pageNum, err);
      }
    }
  };

  useEffect(() => {
    if (pdfDoc && activeWorkspaceTab === 'files') {
      renderPageOnCanvas(pdfPageNum, canvasLeftRef.current, pdfRenderTaskLeft);

      if (twoPagesMode && pdfPageNum + 1 <= pdfPageCount) {
        renderPageOnCanvas(pdfPageNum + 1, canvasRightRef.current, pdfRenderTaskRight);
      }
    }
  }, [pdfDoc, pdfPageNum, pdfScaleLocal, twoPagesMode, activeWorkspaceTab]);

  const toggleFullscreen = () => {
    if (!viewerContainerRef.current) return;
    if (!document.fullscreenElement) {
      viewerContainerRef.current
        .requestFullscreen()
        .then(() => {
          setTimeout(fitToWidth, 200);
        })
        .catch((err) => {
          console.error('Error going fullscreen:', err);
        });
    } else {
      document.exitFullscreen();
    }
  };

  const fitToWidth = async () => {
    if (!pdfDoc || !viewerContainerRef.current) return;
    try {
      const page = await pdfDoc.getPage(pdfPageNum);
      const viewport = page.getViewport({ scale: 1.0 });
      const container = viewerContainerRef.current.querySelector('.pdf-scroll-area');
      if (!container) return;
      const containerWidth = container.clientWidth - 48;
      const targetWidth = twoPagesMode ? containerWidth / 2 - 24 : containerWidth;
      const targetScale = targetWidth / viewport.width;
      if (targetScale > 0.3) {
        setPdfScaleLocal(Number(targetScale.toFixed(2)));
      }
    } catch (err) {
      console.error('Error fitting to width:', err);
    }
  };

  const cp = selectedCourse?.curso_programado;
  const isGuiasCategory = Boolean(cp?.category && cp.category.name === 'Guias');

  useEffect(() => {
    if (pdfDoc && isGuiasCategory) {
      setTimeout(() => {
        if (viewerContainerRef.current && !document.fullscreenElement) {
          viewerContainerRef.current
            .requestFullscreen()
            .then(() => {
              setTimeout(fitToWidth, 300);
            })
            .catch(() => {
              fitToWidth();
            });
        } else {
          fitToWidth();
        }
      }, 600);
    }
  }, [pdfDoc, twoPagesMode]);

  const playPageFlipSound = () => {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      const ctx = new AudioContext();
      const bufferSize = ctx.sampleRate * 0.35;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1200;
      filter.Q.value = 1.2;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start();
    } catch (e) {}
  };

  const triggerNextPage = () => {
    if (pdfPageNum >= pdfPageCount || animatingClass) return;
    playPageFlipSound();
    setAnimatingClass('pdf-page-flip-next');
    setTimeout(() => {
      const step = twoPagesMode ? 2 : 1;
      const nextPage = Math.min(pdfPageNum + step, pdfPageCount);
      onGoToPdfPage(nextPage);
      setAnimatingClass('');
    }, 380);
  };

  const triggerPrevPage = () => {
    if (pdfPageNum <= 1 || animatingClass) return;
    playPageFlipSound();
    setAnimatingClass('pdf-page-flip-prev');
    setTimeout(() => {
      const step = twoPagesMode ? 2 : 1;
      const prevPage = Math.max(pdfPageNum - step, 1);
      onGoToPdfPage(prevPage);
      setAnimatingClass('');
    }, 380);
  };

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!pdfPageCount || activeWorkspaceTab !== 'files') return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        triggerNextPage();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        triggerPrevPage();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pdfPageNum, pdfPageCount, animatingClass, twoPagesMode, activeWorkspaceTab]);

  const checkOpinion = async () => {
    try {
      const res = await window.sapiusAPI.apiGet(`/electron/opinion/check/${selectedCourse.curso_programado.id}`);
      if (res?.is_blocked) {
        onAccountBlocked?.();
        return;
      }
      if (res && res.success) {
        setOpinionPending(res.data?.pending ?? res.pending);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleOpinionSubmit = async (e) => {
    e.preventDefault();
    if (comment.trim().length < 50) {
      setOpinionMsg('El comentario debe contener al menos 50 caracteres.');
      return;
    }
    try {
      setOpinionSubmitting(true);
      setOpinionMsg('');

      const payload = {
        course_id: selectedCourse.curso_programado.id,
        rating,
        comment: comment.trim()
      };

      const res = await window.sapiusAPI.apiPost('/electron/opinion/submit', payload);
      if (res?.is_blocked) {
        onAccountBlocked?.();
        return;
      }
      if (res && res.success) {
        setOpinionMsg('¡Gracias por tu opinión! Tu valoración ha sido registrada.');
        setOpinionPending(false);
      } else {
        setOpinionMsg(res.message || 'Error al enviar opinión.');
      }
    } catch (err) {
      console.error(err);
      setOpinionMsg('Error de red al enviar opinión.');
    } finally {
      setOpinionSubmitting(false);
    }
  };

  const handleOutlineClick = async (dest) => {
    if (!dest || !pdfDoc) return;
    try {
      let pageIndex = null;
      if (typeof dest === 'string') {
        const destObj = await pdfDoc.getDestination(dest);
        if (destObj && destObj[0]) {
          pageIndex = await pdfDoc.getPageIndex(destObj[0]);
        }
      } else if (Array.isArray(dest)) {
        if (dest[0]) {
          pageIndex = await pdfDoc.getPageIndex(dest[0]);
        }
      }

      if (pageIndex !== null) {
        const targetPage = pageIndex + 1;
        if (targetPage >= 1 && targetPage <= pdfPageCount) {
          onGoToPdfPage(targetPage);
        }
      }
    } catch (err) {
      console.error('Error navigating to outline destination:', err);
    }
  };

  const checkIsUnlocked = (item) => {
    const schedule =
      selectedCourse.contenido_programado && selectedCourse.contenido_programado.contenido
        ? selectedCourse.contenido_programado.contenido
        : [];

    if (schedule.length === 0) return true;

    const itemSchedule = schedule.find((x) => x.id == item.id);
    if (!itemSchedule) return true;

    const parseDateStr = (dateStr) => {
      if (!dateStr) return null;
      const parts = dateStr.split('/');
      if (parts.length === 3) {
        return new Date(parts[2], parts[1] - 1, parts[0]);
      }
      return new Date(dateStr);
    };

    const hoyTime = Date.now();
    let fechaInicial = parseDateStr(itemSchedule.fecha_inicial);
    let fechaFinal = null;
    if (itemSchedule.fecha_final) {
      let dateBase = parseDateStr(itemSchedule.fecha_final);
      if (itemSchedule.hora_final) {
        const timeParts = itemSchedule.hora_final.split(':');
        dateBase.setHours(parseInt(timeParts[0]), parseInt(timeParts[1] ?? 0), 0, 0);
      } else {
        dateBase.setHours(23, 59, 59, 999);
      }
      fechaFinal = dateBase;
    }

    const unlockedLessons = selectedCourse.unlockedLessonsData ?? {};
    const unlock = unlockedLessons[item.id];
    if (unlock) {
      fechaFinal = new Date(unlock.until_date);
      fechaFinal.setHours(23, 59, 59, 999);
    }

    let childUnlocked = false;
    if (item.clases && item.clases.length > 0) {
      childUnlocked = item.clases.some((child) => unlockedLessons[child.id] !== undefined);
    }

    const startOk = !fechaInicial || hoyTime >= fechaInicial.getTime();
    const endOk = !fechaFinal || hoyTime <= fechaFinal.getTime();

    return (startOk && endOk) || childUnlocked;
  };

  const getSortedModules = () => {
    const rawModulos = cp?.curso?.lecciones || [];
    const schedule =
      selectedCourse.contenido_programado && selectedCourse.contenido_programado.contenido
        ? selectedCourse.contenido_programado.contenido
        : [];

    return [...rawModulos].sort((a, b) => {
      const itemA = schedule.find((x) => x.id == a.id);
      const itemB = schedule.find((x) => x.id == b.id);
      const ordenA = itemA ? itemA.orden ?? 0 : 0;
      const ordenB = itemB ? itemB.orden ?? 0 : 0;
      return ordenA - ordenB;
    });
  };

  const getSortedClases = (modulo) => {
    const schedule =
      selectedCourse.contenido_programado && selectedCourse.contenido_programado.contenido
        ? selectedCourse.contenido_programado.contenido
        : [];

    return [...(modulo.clases || [])].sort((a, b) => {
      const itemA = schedule.find((x) => x.id == a.id);
      const itemB = schedule.find((x) => x.id == b.id);
      const ordenA = itemA ? itemA.orden ?? 0 : 0;
      const ordenB = itemB ? itemB.orden ?? 0 : 0;
      return ordenA - ordenB;
    });
  };

  if (loadingSyllabus) {
    return (
      <div className="text-center py-20 text-slate-400 font-medium">
        <div className="w-8 h-8 border-2 border-white/10 border-t-blue-500 rounded-full animate-spin mx-auto mb-6"></div>
        <p>Cargando temario y progreso del curso...</p>
      </div>
    );
  }

  const sortedModules = getSortedModules();
  const activeModuleObj = sortedModules.find(
    (m) => m.id === activeLessonId || (m.clases && m.clases.some((c) => c.id === activeLessonId))
  );

  // Datos de la lección activa
  const lessonObj = activeLesson?.leccion || {};
  const hasVideo = Boolean(activeLesson?.video || activeLesson?.videoext);
  const rawVideoUrl = activeLesson?.video
    ? `${serverUrl}/api/electron/medias/stream/${encodeURI(String(activeLesson.video.ruta).replace(/^\/+/, ''))}`
    : activeLesson?.videoext?.ruta || '';
  const isExternalEmbed = !activeLesson?.video && isEmbeddableExternalVideo(rawVideoUrl);

  const hasPdf = Boolean(activeLessonId === 0 || lessonObj.archivo_pdf);
  const rawMedias = Array.isArray(lessonObj.medias)
    ? lessonObj.medias
    : lessonObj.medias && typeof lessonObj.medias === 'object'
    ? Object.values(lessonObj.medias)
    : [];
  const otherFiles = rawMedias.filter((m) => m && m.tipo !== 'video' && m.tipo !== 'videoext');
  const totalMaterialCount = (hasPdf ? 1 : 0) + otherFiles.length;
  const quizzesList = lessonObj.pruebas || [];
  const interactivePdfsList = lessonObj.material_pdfs || [];

  // Renderizador del Visor PDF Protegido (reutilizable en Guías o Pestaña de Material)
  const renderProtectedPdfViewer = () => (
    <div
      ref={viewerContainerRef}
      className="bg-slate-900 border border-white/10 rounded-2xl overflow-hidden flex flex-col max-h-[740px] shadow-2xl"
    >
      <div className="pdf-toolbar flex flex-wrap justify-between items-center gap-2 bg-slate-950/90 p-3.5 border-b border-white/10">
        <div className="flex items-center gap-2">
          {pdfOutline && pdfOutline.length > 0 && (
            <button
              type="button"
              onClick={() => setShowOutline(!showOutline)}
              className={`py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all border cursor-pointer ${
                showOutline
                  ? 'bg-blue-600 border-blue-500 text-white'
                  : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.07]'
              }`}
              title="Mostrar índice"
            >
              📂 <span className="hidden sm:inline">Índice</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setPdfScaleLocal((prev) => Math.min(prev + 0.15, 2.5))}
            className="p-1.5 px-2.5 bg-white/[0.03] border border-white/10 rounded-lg text-xs hover:bg-white/[0.07] text-slate-200 font-bold cursor-pointer"
            title="Acercar"
          >
            🔍+
          </button>
          <span className="text-[11px] font-mono text-slate-400 px-1">
            {Math.round(pdfScaleLocal * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setPdfScaleLocal((prev) => Math.max(prev - 0.15, 0.65))}
            className="p-1.5 px-2.5 bg-white/[0.03] border border-white/10 rounded-lg text-xs hover:bg-white/[0.07] text-slate-200 font-bold cursor-pointer"
            title="Alejar"
          >
            🔍-
          </button>
          <button
            type="button"
            onClick={fitToWidth}
            className="py-1.5 px-2.5 bg-white/[0.03] border border-white/10 rounded-lg text-xs hover:bg-white/[0.07] text-slate-200 font-semibold cursor-pointer"
            title="Ajustar al ancho"
          >
            ↔️ <span className="hidden sm:inline">Ajustar</span>
          </button>
          <button
            type="button"
            onClick={() => setTwoPagesMode(!twoPagesMode)}
            className={`py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all border cursor-pointer ${
              twoPagesMode
                ? 'bg-blue-600 border-blue-500 text-white'
                : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.07]'
            }`}
            title="Modo libro (Dos páginas)"
          >
            📖 <span className="hidden lg:inline">{twoPagesMode ? '1 Pág.' : '2 Págs.'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            disabled={pdfPageNum <= 1}
            onClick={triggerPrevPage}
            className="py-1.5 px-3 bg-white/[0.03] border border-white/10 rounded-lg text-xs font-semibold hover:bg-white/[0.07] disabled:opacity-40 cursor-pointer text-white"
          >
            ‹ Ant
          </button>
          <span className="pdf-page-indicator text-[11px] font-bold uppercase tracking-wider text-slate-200 bg-white/[0.03] py-1.5 px-3 border border-white/10 rounded-lg">
            Pág. {pdfPageNum}{' '}
            {twoPagesMode && pdfPageNum + 1 <= pdfPageCount ? ` - ${pdfPageNum + 1}` : ''} /{' '}
            {pdfPageCount || '--'}
          </span>
          <button
            disabled={
              pdfPageNum >= pdfPageCount || (twoPagesMode && pdfPageNum + 1 >= pdfPageCount)
            }
            onClick={triggerNextPage}
            className="py-1.5 px-3 bg-white/[0.03] border border-white/10 rounded-lg text-xs font-semibold hover:bg-white/[0.07] disabled:opacity-40 cursor-pointer text-white"
          >
            Sig ›
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleFullscreen}
            className="py-1.5 px-3 bg-white/[0.03] border border-white/10 rounded-lg text-xs hover:bg-white/[0.07] text-slate-200 cursor-pointer flex items-center gap-1.5 font-semibold"
            title="Pantalla Completa"
          >
            📺 <span className="hidden sm:inline">Pantalla Completa</span>
          </button>
        </div>
      </div>

      <div className="flex grow overflow-hidden h-[620px] bg-[#050912]">
        {showOutline && pdfOutline && pdfOutline.length > 0 && (
          <div className="w-64 border-r border-white/10 bg-slate-950/80 overflow-y-auto p-3 flex flex-col gap-1.5 shrink-0 select-none">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-2 mb-2 block">
              Índice de Temas
            </span>
            {pdfOutline.map((item, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleOutlineClick(item.dest)}
                className="text-left w-full p-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/[0.05] hover:text-white transition-all truncate cursor-pointer block border border-transparent hover:border-white/10"
                title={item.title}
              >
                📄 {item.title}
              </button>
            ))}
          </div>
        )}

        <div className="pdf-scroll-area grow overflow-auto p-4 sm:p-6 flex justify-center items-start h-full pdf-book-container">
          <div className={`pdf-page-wrapper flex justify-center items-center gap-6 ${animatingClass}`}>
            <div className="shadow-2xl bg-white rounded-lg overflow-hidden border border-white/10 flex-shrink-0">
              <canvas ref={canvasLeftRef}></canvas>
            </div>
            {twoPagesMode && pdfPageNum + 1 <= pdfPageCount && (
              <div className="shadow-2xl bg-white rounded-lg overflow-hidden border border-white/10 flex-shrink-0">
                <canvas ref={canvasRightRef}></canvas>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="view-pane active max-w-[1600px] mx-auto w-full">
      {/* BARRA SUPERIOR DE NAVEGACIÓN Y ACCESOS RÁPIDOS (Homologada con Detail.tsx y Lesson.tsx) */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-2">
          {activeLesson && !isGuiasCategory ? (
            <>
              <button
                type="button"
                onClick={onCloseLesson}
                className="bg-white/[0.03] hover:bg-white/[0.08] border border-white/10 text-slate-200 hover:text-white text-xs font-semibold py-2 px-3.5 rounded-xl cursor-pointer inline-flex items-center gap-2 transition-all"
              >
                <svg className="w-4 h-4 text-blue-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m15 18-6-6 6-6" />
                </svg>
                <span>Regresar al temario</span>
              </button>
              <button
                type="button"
                onClick={onBackToCourses}
                className="text-slate-400 hover:text-slate-200 text-xs font-medium py-2 px-2.5 rounded-xl cursor-pointer transition-colors"
              >
                Mis Cursos
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onBackToCourses}
              className="bg-white/[0.03] hover:bg-white/[0.08] border border-white/10 text-slate-200 hover:text-white text-xs font-semibold py-2 px-3.5 rounded-xl cursor-pointer inline-flex items-center gap-2 transition-all"
            >
              <svg className="w-4 h-4 text-blue-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="m15 18-6-6 6-6" />
              </svg>
              <span>Volver a Mis Cursos</span>
            </button>
          )}
        </div>

        {!isGuiasCategory && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab?.('progress')}
              className="bg-slate-900/80 hover:bg-slate-800 border border-white/10 text-slate-200 text-xs font-semibold py-2 px-3.5 rounded-xl cursor-pointer inline-flex items-center gap-2 transition-all shadow-sm"
            >
              <svg className="w-4 h-4 text-indigo-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 20V10" />
                <path d="M18 20V4" />
                <path d="M6 20v-4" />
              </svg>
              <span>Mi Progreso</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab?.('homework')}
              className="bg-slate-900/80 hover:bg-slate-800 border border-white/10 text-slate-200 text-xs font-semibold py-2 px-3.5 rounded-xl cursor-pointer inline-flex items-center gap-2 transition-all shadow-sm"
            >
              <svg className="w-4 h-4 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <rect width="8" height="4" x="8" y="2" rx="1" ry="1" />
                <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                <path d="m9 14 2 2 4-4" />
              </svg>
              <span>Mis Tareas</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab?.('grades')}
              className="bg-slate-900/80 hover:bg-slate-800 border border-white/10 text-slate-200 text-xs font-semibold py-2 px-3.5 rounded-xl cursor-pointer inline-flex items-center gap-2 transition-all shadow-sm"
            >
              <svg className="w-4 h-4 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
              </svg>
              <span>Calificaciones</span>
            </button>
          </div>
        )}
      </div>

      {/* =====================================================================================
          VISTA 1: TEMARIO GENERAL DEL CURSO (Cuando no hay lección activa) -> Homólogo a Detail.tsx
         ===================================================================================== */}
      {!activeLesson && !loadingLesson ? (
        <div className="space-y-8">
          {/* Course Header Hero Banner */}
          <div className="course-detail-header relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-indigo-950 to-blue-950 p-6 sm:p-8 text-white shadow-xl border border-white/10">
            <div className="relative z-10 grid grid-cols-1 lg:grid-cols-3 gap-8 items-center">
              <div className="lg:col-span-2 space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="bg-blue-600 text-white text-xs font-bold px-3 py-1 rounded-lg shadow-sm">
                    {cp?.category?.name || 'Curso Sapius'}
                  </span>
                  {cp?.identificador && (
                    <span className="text-xs font-semibold text-white/80 border border-white/20 px-2.5 py-0.5 rounded-lg">
                      {cp.identificador}
                    </span>
                  )}
                </div>

                <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-white">
                  {cp?.curso?.titulo || 'Curso'}
                </h1>

                {cp?.curso?.descripcion && (
                  <div>
                    <div
                      className={`text-blue-100/90 text-sm leading-relaxed prose prose-invert prose-sm max-w-none transition-all duration-300 ${
                        isCourseDescExpanded ? '' : 'line-clamp-2 max-h-12 overflow-hidden'
                      }`}
                      dangerouslySetInnerHTML={{ __html: cp.curso.descripcion }}
                    />
                    {cp.curso.descripcion.replace(/<[^>]*>/g, '').length > 100 && (
                      <button
                        type="button"
                        onClick={() => setIsCourseDescExpanded(!isCourseDescExpanded)}
                        className="mt-1.5 text-xs font-bold text-blue-300 hover:text-white transition-colors flex items-center gap-1 cursor-pointer"
                      >
                        <span>
                          {isCourseDescExpanded
                            ? '▲ Ocultar descripción'
                            : '▼ Ver descripción completa'}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-4 text-xs text-blue-200/80 pt-1">
                  <span>
                    Instructor:{' '}
                    <strong className="text-white">
                      {cp?.instructor ? cp.instructor.nombre_completo : 'Por asignar'}
                    </strong>
                  </span>
                  {cp?.fecha_inicio_venta && (
                    <span>
                      • Inicio: {new Date(cp.fecha_inicio_venta).toLocaleDateString('es-ES')}
                    </span>
                  )}
                  {cp?.fecha_fin && (
                    <span>• Vence: {new Date(cp.fecha_fin).toLocaleDateString('es-ES')}</span>
                  )}
                </div>
              </div>

              {/* Tarjeta Glassmorphic de Progreso */}
              <div className="bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-6 text-white space-y-4 shadow-inner">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-blue-200">
                    Tu Progreso
                  </span>
                  <span className="text-2xl sm:text-3xl font-extrabold text-white">
                    {selectedCourse.globalProgress || 0}%
                  </span>
                </div>
                <div className="w-full bg-white/20 h-3 rounded-full overflow-hidden p-[1px]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-blue-400 via-indigo-400 to-emerald-400 transition-all duration-500 ease-out"
                    style={{ width: `${selectedCourse.globalProgress || 0}%` }}
                  />
                </div>
                <div className="text-xs text-blue-100/90 flex items-center justify-between font-medium">
                  <span>
                    {selectedCourse.completedLessons?.length || 0} lecciones completadas
                  </span>
                  <span className="text-base" title="Progreso del curso">
                    🏆
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Formulario de Valoración (Si aplica al superar 90% del curso) */}
          {opinionPending && (
            <div className="bg-slate-900/70 border border-amber-500/30 rounded-2xl p-6 max-w-2xl mx-auto text-center shadow-lg">
              <span className="text-3xl block mb-1">⭐</span>
              <h2 className="text-base sm:text-lg font-bold text-white">
                ¡Has completado gran parte de este curso!
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Tu retroalimentación es muy valiosa para nosotros. Califica tu experiencia y déjanos un comentario.
              </p>

              {opinionMsg && (
                <div className="mt-3 p-3 bg-white/5 border border-white/10 rounded-xl text-xs text-amber-400 font-semibold">
                  {opinionMsg}
                </div>
              )}

              <form onSubmit={handleOpinionSubmit} className="w-full mt-4 space-y-3">
                <div className="flex justify-center gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      className={`text-2xl transition-transform hover:scale-110 cursor-pointer ${
                        star <= rating ? 'text-amber-400' : 'text-slate-600'
                      }`}
                    >
                      ★
                    </button>
                  ))}
                </div>
                <textarea
                  rows="2"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Escribe tu opinión del curso aquí (mínimo 50 caracteres)..."
                  className="w-full p-3 bg-slate-950/60 border border-white/10 rounded-xl text-white text-xs focus:outline-none focus:border-blue-500/50 resize-none"
                  required
                />
                <button
                  type="submit"
                  disabled={opinionSubmitting}
                  className="py-2.5 px-6 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer"
                >
                  {opinionSubmitting ? 'Enviando opinión...' : 'Enviar Valoración'}
                </button>
              </form>
            </div>
          )}

          {/* Contenido del Curso (Acordeón de Módulos y Clases homologado con Detail.tsx) */}
          {!isGuiasCategory && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                  Contenido del Curso
                </h2>
                <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                  Explora los módulos y clases disponibles para tu preparación
                </p>
              </div>

              <div className="modules-accordion space-y-4">
                {sortedModules.map((modulo, idx) => {
                  const isExpanded = !!expandedModules[modulo.id];
                  const isModuleUnlocked = checkIsUnlocked(modulo);

                  return (
                    <div
                      key={modulo.id}
                      className={`border rounded-2xl bg-slate-900/60 shadow-sm overflow-hidden transition-all ${
                        isModuleUnlocked
                          ? 'border-white/10'
                          : 'border-rose-500/15 opacity-60'
                      }`}
                    >
                      <div
                        onClick={() => isModuleUnlocked && onToggleModule(modulo.id)}
                        className={`flex items-center justify-between p-4 sm:px-5 transition-colors ${
                          isModuleUnlocked
                            ? 'cursor-pointer hover:bg-white/[0.03]'
                            : 'cursor-not-allowed bg-black/20'
                        }`}
                      >
                        <div className="flex items-center gap-4 text-left flex-1 min-w-0 pr-3">
                          <div
                            className={`flex items-center justify-center w-10 h-10 rounded-xl font-bold text-sm shrink-0 ${
                              isModuleUnlocked
                                ? 'bg-blue-500/15 text-blue-400 border border-blue-500/20'
                                : 'bg-slate-800 text-slate-500'
                            }`}
                          >
                            {isModuleUnlocked ? idx + 1 : '🔒'}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-bold text-sm sm:text-base text-slate-100 truncate">
                                {modulo.titulo}
                              </h3>
                              {!isModuleUnlocked && (
                                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-400 border border-amber-500/20">
                                  Programado
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 mt-0.5">
                              <span>
                                {modulo.completedCount} de {modulo.totalClases} completadas
                              </span>
                              <span>•</span>
                              <span className="text-blue-400 font-semibold">
                                {modulo.progress}% avance
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          {isModuleUnlocked && (
                            <span className="text-xs text-slate-400">
                              {isExpanded ? '▲' : '▼'}
                            </span>
                          )}
                        </div>
                      </div>

                      {isExpanded && isModuleUnlocked && modulo.clases && (
                        <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-white/5 space-y-2 bg-slate-950/30">
                          {getSortedClases(modulo).map((clase) => {
                            const isClassCompleted = selectedCourse.completedLessons
                              ? selectedCourse.completedLessons.includes(clase.id)
                              : false;
                            const isClassUnlocked = checkIsUnlocked(clase);

                            if (!isClassUnlocked) {
                              return (
                                <div
                                  key={clase.id}
                                  className="flex items-center justify-between p-3.5 rounded-xl border border-white/5 bg-slate-900/30 text-slate-500 cursor-not-allowed"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <span className="text-sm shrink-0">🔒</span>
                                    <span className="text-xs sm:text-sm font-medium truncate">
                                      {clase.titulo}
                                    </span>
                                  </div>
                                  <span className="text-[11px] font-semibold uppercase">
                                    Bloqueado
                                  </span>
                                </div>
                              );
                            }

                            return (
                              <div
                                key={clase.id}
                                onClick={() => onSelectLesson(clase.id, cp.id)}
                                className="flex items-center justify-between p-3.5 rounded-xl border border-white/5 bg-slate-900/70 hover:bg-blue-500/10 hover:border-blue-500/30 transition-all duration-150 cursor-pointer group"
                              >
                                <div className="flex items-center gap-3 min-w-0 pr-2">
                                  {isClassCompleted ? (
                                    <span className="w-5 h-5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center text-xs font-bold shrink-0">
                                      ✓
                                    </span>
                                  ) : (
                                    <span className="w-5 h-5 rounded-full border-2 border-slate-600 group-hover:border-blue-400 shrink-0" />
                                  )}
                                  <span className="text-xs sm:text-sm font-semibold text-slate-200 group-hover:text-blue-400 truncate">
                                    {clase.titulo}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 text-xs text-slate-400 group-hover:text-blue-400 shrink-0 font-semibold">
                                  <span>Abrir clase</span>
                                  <span>→</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : loadingLesson ? (
        <div className="text-center py-24 text-slate-400 font-medium bg-slate-900/30 border border-white/5 rounded-2xl">
          <div className="w-8 h-8 border-2 border-white/10 border-t-blue-500 rounded-full animate-spin mx-auto mb-4"></div>
          <p>Cargando contenido de la lección...</p>
        </div>
      ) : (
        /* =====================================================================================
           VISTA 2: VENTANA DE VIDEO / AULA VIRTUAL (Lección Activa) -> Homólogo a Lesson.tsx
           Distribución 70% Izquierda (Reproductor 16:9 + Header + Pestañas) / 30% Derecha (Temario Sticky)
           ===================================================================================== */
        <div className="flex flex-col lg:flex-row gap-6 items-start">
          {/* PANEL IZQUIERDO: Reproductor de Video, Título/Completado y Pestañas (70%) */}
          <div className="lesson-main flex-1 min-w-0 w-full space-y-6">
            {/* 1. Reproductor de Video 16:9 o Visor Principal */}
            {hasVideo ? (
              <div className="aspect-video w-full rounded-2xl overflow-hidden bg-black shadow-2xl border border-white/10 relative">
                {isExternalEmbed ? (
                  <iframe
                    src={getEmbedVideoUrl(rawVideoUrl)}
                    title={lessonObj.titulo || 'Video de la clase'}
                    className="w-full h-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                ) : (
                  <video
                    src={rawVideoUrl}
                    controls
                    controlsList="nodownload"
                    disablePictureInPicture
                    onContextMenu={(e) => e.preventDefault()}
                    className="w-full h-full object-contain bg-black outline-none"
                  >
                    Tu navegador no soporta el formato de video.
                  </video>
                )}
              </div>
            ) : activeLessonId === 0 || isGuiasCategory ? (
              renderProtectedPdfViewer()
            ) : (
              <div className="aspect-video max-h-[300px] w-full rounded-2xl overflow-hidden bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 shadow-xl border border-white/10 flex flex-col items-center justify-center text-white p-6 text-center">
                <div className="w-14 h-14 rounded-2xl bg-blue-500/15 border border-blue-400/20 flex items-center justify-center text-2xl mb-3">
                  📖
                </div>
                <h2 className="text-xl sm:text-2xl font-bold text-white">
                  {lessonObj.titulo}
                </h2>
                <p className="text-xs sm:text-sm text-blue-200/80 mt-1.5 max-w-md">
                  Esta lección contiene recursos de lectura, documentos o evaluaciones en las pestañas inferiores.
                </p>
                {hasPdf && (
                  <button
                    type="button"
                    onClick={() => setActiveWorkspaceTab('files')}
                    className="mt-4 py-2 px-4 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold cursor-pointer transition-all shadow-md"
                  >
                    📄 Abrir Documento PDF de la Clase
                  </button>
                )}
              </div>
            )}

            {/* 2. Barra de Título de la Lección y Botón de Completado (Homólogo a Lesson.tsx) */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 py-3 border-b border-white/10 pb-5">
              <div className="space-y-1.5 min-w-0">
                <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold tracking-tight text-white">
                  {activeLessonId === 0 ? 'Guía de Estudio Protegida' : lessonObj.titulo}
                </h1>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-blue-400 border border-blue-500/30 bg-blue-500/10 px-2.5 py-0.5 rounded-lg">
                    {cp?.curso?.titulo || 'Curso'}
                  </span>
                  {activeModuleObj && (
                    <span className="text-xs font-medium text-slate-400 bg-white/[0.03] border border-white/10 px-2.5 py-0.5 rounded-lg">
                      {activeModuleObj.titulo}
                    </span>
                  )}
                </div>
              </div>

              {activeLessonId !== 0 && (
                <button
                  type="button"
                  onClick={onToggleCompletion}
                  className={`shrink-0 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold transition-all duration-200 border inline-flex items-center justify-center gap-2 cursor-pointer shadow-sm ${
                    lessonCompleted
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500 shadow-emerald-600/20'
                      : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-white/15'
                  }`}
                >
                  <span className="text-sm">{lessonCompleted ? '✓' : '○'}</span>
                  <span>
                    {lessonCompleted ? 'Completada' : 'Marcar como completada'}
                  </span>
                </button>
              )}
            </div>

            {/* 3. Sistema de Pestañas Homologado con Lesson.tsx (Resumen | Material | Exámenes | PDF Interactivo | Tarea) */}
            {!isGuiasCategory && (
              <div className="space-y-5">
                <div className="bg-slate-900/90 backdrop-blur-md p-1.5 rounded-2xl flex w-full overflow-x-auto gap-1.5 shadow-inner border border-white/10">
                  <button
                    type="button"
                    onClick={() => setActiveWorkspaceTab('content')}
                    className={`flex-1 min-w-[110px] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                      activeWorkspaceTab === 'content'
                        ? 'bg-slate-950 text-indigo-400 shadow-sm border border-indigo-500/30'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.03]'
                    }`}
                  >
                    <span>📖</span>
                    <span>Resumen</span>
                  </button>

                  {totalMaterialCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveWorkspaceTab('files')}
                      className={`flex-1 min-w-[120px] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                        activeWorkspaceTab === 'files'
                          ? 'bg-slate-950 text-blue-400 shadow-sm border border-blue-500/30'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.03]'
                      }`}
                    >
                      <span>📄</span>
                      <span>Material</span>
                      <span className="bg-slate-800 text-slate-200 text-[10px] px-1.5 py-0.5 rounded-md">
                        {totalMaterialCount}
                      </span>
                    </button>
                  )}

                  {quizzesList.length > 0 && (
                    <button
                      type="button"
                      id="tutorial-exams-card"
                      onClick={() => setActiveWorkspaceTab('quizzes')}
                      className={`flex-1 min-w-[125px] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                        activeWorkspaceTab === 'quizzes'
                          ? 'bg-slate-950 text-purple-400 shadow-sm border border-purple-500/30'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.03]'
                      }`}
                    >
                      <span>🧠</span>
                      <span>Exámenes</span>
                      <span className="bg-slate-800 text-slate-200 text-[10px] px-1.5 py-0.5 rounded-md">
                        {quizzesList.length}
                      </span>
                    </button>
                  )}

                  {interactivePdfsList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveWorkspaceTab('interactive_pdfs')}
                      className={`flex-1 min-w-[140px] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                        activeWorkspaceTab === 'interactive_pdfs'
                          ? 'bg-slate-950 text-amber-400 shadow-sm border border-amber-500/30'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.03]'
                      }`}
                    >
                      <span>✍️</span>
                      <span>PDF Interactivo</span>
                      <span className="bg-slate-800 text-slate-200 text-[10px] px-1.5 py-0.5 rounded-md">
                        {interactivePdfsList.length}
                      </span>
                    </button>
                  )}

                  {activeLessonId !== 0 && (
                    <button
                      type="button"
                      id="tutorial-homework-card"
                      onClick={() => setActiveWorkspaceTab('homework')}
                      className={`flex-1 min-w-[110px] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                        activeWorkspaceTab === 'homework'
                          ? 'bg-slate-950 text-emerald-400 shadow-sm border border-emerald-500/30'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.03]'
                      }`}
                    >
                      <span>☁️</span>
                      <span>Tarea</span>
                      {homeworkStatus && (
                        <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                      )}
                    </button>
                  )}
                </div>

                {/* CONTENIDO PESTAÑA 1: RESUMEN / DESCRIPCIÓN */}
                {activeWorkspaceTab === 'content' && (
                  <div className="bg-slate-900/60 border border-white/10 rounded-2xl p-6 shadow-sm transition-all duration-300">
                    <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                        <span>📝</span> Notas y Descripción de la Clase
                      </span>
                      {lessonObj.contenido &&
                        lessonObj.contenido.replace(/<[^>]*>/g, '').length > 220 && (
                          <button
                            type="button"
                            onClick={() =>
                              setIsLessonContentExpanded(!isLessonContentExpanded)
                            }
                            className="text-xs font-semibold text-blue-400 hover:text-blue-300 transition-colors flex items-center gap-1.5 cursor-pointer bg-white/[0.03] px-3 py-1 rounded-lg border border-white/10 hover:bg-white/[0.06]"
                          >
                            <span>
                              {isLessonContentExpanded
                                ? '▲ Colapsar descripción'
                                : '▼ Expandir descripción'}
                            </span>
                          </button>
                        )}
                    </div>

                    {lessonObj.contenido ? (
                      <>
                        <div
                          className={`lesson-text-content leading-relaxed text-sm sm:text-base text-slate-300 prose prose-invert max-w-none transition-all duration-300 ${
                            isLessonContentExpanded
                              ? ''
                              : 'max-h-36 overflow-hidden relative'
                          }`}
                          dangerouslySetInnerHTML={{
                            __html: lessonObj.contenido
                          }}
                        />
                        {!isLessonContentExpanded &&
                          lessonObj.contenido.replace(/<[^>]*>/g, '').length > 220 && (
                            <div className="pt-3 text-center border-t border-white/5 mt-3">
                              <button
                                type="button"
                                onClick={() => setIsLessonContentExpanded(true)}
                                className="text-xs font-bold text-blue-400 hover:text-blue-300 cursor-pointer"
                              >
                                Ver descripción completa...
                              </button>
                            </div>
                          )}
                      </>
                    ) : (
                      <div className="flex flex-col items-center justify-center py-8 text-slate-500">
                        <span className="text-2xl mb-2 opacity-50">📄</span>
                        <p className="italic text-xs sm:text-sm">
                          No hay notas adicionales del instructor para esta clase.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* CONTENIDO PESTAÑA 2: MATERIAL Y VISOR PDF */}
                {activeWorkspaceTab === 'files' && (
                  <div className="space-y-5">
                    {hasPdf && renderProtectedPdfViewer()}

                    {otherFiles.length > 0 && (
                      <div className="bg-slate-900/60 border border-white/10 rounded-2xl p-6 space-y-4">
                        <div>
                          <h3 className="text-base font-bold text-white flex items-center gap-2">
                            <span>📚</span> Materiales de Estudio Adicionales
                          </h3>
                          <p className="text-xs text-slate-400">
                            Recursos digitales y enlaces de apoyo de la lección
                          </p>
                        </div>

                        <div className="space-y-3">
                          {otherFiles.map((file, idx) => {
                            const isLink =
                              file.tipo === 'liga' || file.tipo === 'link';
                            const fileUrl = isLink
                              ? file.ruta
                              : `${serverUrl}/alumno/medias/stream/${file.ruta}`;
                            return (
                              <div
                                key={file.id || idx}
                                className="flex items-center justify-between gap-3 p-4 rounded-xl border border-white/10 bg-slate-950/50 hover:bg-slate-950 transition-colors"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="w-10 h-10 rounded-full bg-blue-500/15 border border-blue-500/20 flex items-center justify-center shrink-0 text-sm">
                                    {isLink ? '🔗' : '📄'}
                                  </div>
                                  <div className="min-w-0">
                                    <span className="font-semibold text-xs sm:text-sm text-slate-200 block truncate">
                                      {file.titulo || file.nombre || 'Recurso Adjunto'}
                                    </span>
                                    <span className="text-[11px] text-slate-500">
                                      {isLink ? 'Enlace externo' : 'Material de apoyo'}
                                    </span>
                                  </div>
                                </div>

                                <a
                                  href={fileUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="shrink-0 py-2 px-3.5 bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 rounded-xl text-xs font-bold text-white transition-all"
                                >
                                  {isLink ? 'Abrir Enlace ↗' : 'Ver Recurso ↗'}
                                </a>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* CONTENIDO PESTAÑA 3: EVALUACIONES / EXÁMENES */}
                {activeWorkspaceTab === 'quizzes' && (
                  <div className="bg-slate-900/60 border border-white/10 rounded-2xl p-6 space-y-4">
                    <div>
                      <h3 className="text-base font-bold text-white flex items-center gap-2">
                        <span>🧠</span> Evaluaciones de la Clase
                      </h3>
                      <p className="text-xs text-slate-400">
                        Demuestra lo que has aprendido en esta lección
                      </p>
                    </div>

                    <div className="space-y-3">
                      {quizzesList.map((pr) => {
                        const finishedAttempts =
                          pr.examenes?.filter((ex) => ex.finalizado === 'si') || [];
                        const pendingFeedbackExam = finishedAttempts.find(
                          (ex) => ex.retro_visualizado === 'no'
                        );
                        const remainingOportunidades =
                          pr.oportunidades - finishedAttempts.length;

                        let buttonText = 'Comenzar Examen';
                        let buttonColorClass =
                          'bg-purple-600 hover:bg-purple-500 text-white shadow-md shadow-purple-600/20';
                        let isDisabled = false;
                        let onClickAction = () => onLaunchExam(pr.id);

                        if (pendingFeedbackExam) {
                          buttonText = 'Ver retroalimentación';
                          buttonColorClass =
                            'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/20';
                          onClickAction = () =>
                            onLaunchExam(pr.id, pendingFeedbackExam.id);
                        } else if (remainingOportunidades <= 0) {
                          buttonText = 'Sin intentos disponibles';
                          buttonColorClass =
                            'bg-slate-800 text-slate-500 border border-white/5 cursor-not-allowed';
                          isDisabled = true;
                          onClickAction = () => {};
                        }

                        return (
                          <div
                            key={pr.id}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-xl border border-purple-500/20 bg-gradient-to-r from-purple-950/25 to-slate-950/60"
                          >
                            <div className="space-y-1">
                              <h4 className="font-bold text-sm sm:text-base text-white">
                                {pr.titulo}
                              </h4>
                              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                                {pr.preguntas_count !== undefined && (
                                  <span>{pr.preguntas_count} preguntas</span>
                                )}
                                <span>•</span>
                                <span>
                                  {Math.max(0, remainingOportunidades)} de{' '}
                                  {pr.oportunidades} oportunidades disponibles
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={onClickAction}
                              disabled={isDisabled}
                              className={`py-2.5 px-4 rounded-xl text-xs font-bold cursor-pointer transition-all shrink-0 ${buttonColorClass}`}
                            >
                              {buttonText}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* CONTENIDO PESTAÑA 4: PDF INTERACTIVO */}
                {activeWorkspaceTab === 'interactive_pdfs' && (
                  <div className="bg-slate-900/60 border border-white/10 rounded-2xl p-6 space-y-4">
                    <div>
                      <h3 className="text-base font-bold text-white flex items-center gap-2">
                        <span>✍️</span> PDFs Interactivos
                      </h3>
                      <p className="text-xs text-slate-400">
                        Resuelve los ejercicios directamente en el visor interactivo
                      </p>
                    </div>

                    <div className="space-y-3">
                      {interactivePdfsList.map((mat) => (
                        <div
                          key={mat.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-xl border border-amber-500/20 bg-gradient-to-r from-amber-950/25 to-slate-950/60"
                        >
                          <div>
                            <h4 className="font-bold text-sm sm:text-base text-white">
                              {mat.titulo}
                            </h4>
                            <p className="text-xs text-slate-400 mt-0.5">
                              Actividad interactiva evaluable
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => onLaunchInteractivePdf(mat.id)}
                              className="py-2.5 px-4 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold cursor-pointer transition-all shadow-md shadow-amber-600/20"
                            >
                              Abrir y Resolver
                            </button>
                            {Boolean(mat.allow_download) && (
                              <button
                                type="button"
                                onClick={() => onDownloadInteractivePdfRaw(mat.id)}
                                className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/10 rounded-xl text-xs font-bold cursor-pointer transition-all"
                                title="Descargar PDF Original"
                              >
                                📥 Descargar
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* CONTENIDO PESTAÑA 5: ENTREGA DE TAREA */}
                {activeWorkspaceTab === 'homework' && activeLessonId !== 0 && (
                  <div className="bg-slate-900/60 border border-white/10 rounded-2xl p-6 space-y-4">
                    <div>
                      <h3 className="text-base font-bold text-white flex items-center gap-2">
                        <span>☁️</span> Entrega de Tarea
                      </h3>
                      <p className="text-xs text-slate-400">
                        Sube tu archivo (.pdf, .zip, .doc, .docx) para que el instructor lo revise
                      </p>
                    </div>

                    {lessonObj.resumen && (
                      <div className="p-4 rounded-xl bg-slate-950/60 border border-white/10 space-y-1.5">
                        <h5 className="text-xs font-bold uppercase tracking-wider text-indigo-400">
                          Instrucciones de la actividad:
                        </h5>
                        <div
                          className="text-xs sm:text-sm text-slate-300 prose prose-invert prose-sm max-w-none"
                          dangerouslySetInnerHTML={{ __html: lessonObj.resumen }}
                        />
                      </div>
                    )}

                    {homeworkStatus ? (
                      <div className="bg-emerald-500/10 border border-emerald-500/25 p-5 rounded-xl flex items-center justify-between gap-4">
                        <div className="space-y-1">
                          <strong className="flex items-center gap-2 text-sm text-emerald-400 font-bold">
                            <span>✅</span> ¡Tarea enviada correctamente!
                          </strong>
                          <span className="text-xs text-slate-300 block">
                            Estado:{' '}
                            {homeworkStatus.calificada
                              ? `Calificada (${homeworkStatus.calificacion}/10)`
                              : 'Entregada para revisión del instructor'}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <form
                        onSubmit={onHomeworkSubmit}
                        className="form-homework flex flex-col gap-4 bg-indigo-950/20 p-5 rounded-xl border border-indigo-500/20"
                      >
                        <div className="border-2 border-dashed border-white/15 rounded-2xl py-6 px-4 text-center cursor-pointer flex flex-col items-center gap-2 hover:border-blue-500/60 hover:bg-blue-500/[0.03] transition relative">
                          <span className="text-2xl">📥</span>
                          <span className="text-xs text-slate-300 font-semibold truncate max-w-full">
                            {uploadedFile
                              ? uploadedFile.name
                              : 'Haz clic o arrastra un archivo para subir (.pdf, .zip, .docx)'}
                          </span>
                          <input
                            type="file"
                            onChange={onFileChange}
                            className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                          />
                        </div>
                        <textarea
                          placeholder="Comentario sobre tu entrega (opcional)..."
                          value={homeworkText}
                          onChange={(e) => onFileChange(e, true)}
                          className="w-full py-2.5 px-4 bg-slate-950/60 border border-white/10 rounded-xl text-white text-xs outline-none resize-none focus:border-blue-500/50"
                          rows="2"
                        />
                        <button
                          type="submit"
                          disabled={!uploadedFile || submittingHomework}
                          className="py-2.5 px-5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer w-max"
                        >
                          {submittingHomework ? 'Subiendo archivo...' : 'Subir Tarea'}
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* PANEL DERECHO: TEMARIO STICKY DEL AULA (30% - Homólogo a Lesson.tsx) */}
          {!isGuiasCategory && (
            <div className="w-full lg:w-[360px] xl:w-[390px] shrink-0">
              <div className="sticky top-4 bg-slate-900/80 backdrop-blur-xl rounded-2xl border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100vh-140px)]">
                {/* Header del Sidebar de Contenido */}
                <div className="p-4 border-b border-white/10 bg-slate-950/70 flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2.5">
                    <svg className="w-5 h-5 text-blue-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="8" x2="21" y1="6" y2="6" />
                      <line x1="8" x2="21" y1="12" y2="12" />
                      <line x1="8" x2="21" y1="18" y2="18" />
                      <line x1="3" x2="3.01" y1="6" y2="6" />
                      <line x1="3" x2="3.01" y1="12" y2="12" />
                      <line x1="3" x2="3.01" y1="18" y2="18" />
                    </svg>
                    <h3 className="font-bold text-sm text-white">
                      Contenido del Curso
                    </h3>
                  </div>
                  <span className="text-xs font-extrabold text-blue-400 bg-blue-500/10 px-2.5 py-0.5 rounded-full border border-blue-500/20">
                    {selectedCourse.globalProgress || 0}%
                  </span>
                </div>

                {/* Lista Scrollable de Módulos y Clases */}
                <div className="modules-accordion overflow-y-auto flex-1 divide-y divide-white/5">
                  {sortedModules.map((modulo, i) => {
                    const isExpanded = !!expandedModules[modulo.id];
                    const isModuleUnlocked = checkIsUnlocked(modulo);

                    return (
                      <div key={modulo.id} className="bg-transparent">
                        <button
                          type="button"
                          onClick={() => isModuleUnlocked && onToggleModule(modulo.id)}
                          className={`w-full px-4 py-3.5 flex items-center justify-between text-left transition-colors ${
                            isModuleUnlocked
                              ? 'hover:bg-white/[0.04] cursor-pointer'
                              : 'opacity-50 cursor-not-allowed bg-black/20'
                          }`}
                        >
                          <div className="flex flex-col gap-0.5 min-w-0 pr-2">
                            <span className="text-[11px] text-slate-400 font-semibold flex items-center gap-1.5">
                              {!isModuleUnlocked && <span>🔒</span>}
                              <span>Módulo {i + 1}</span>
                              <span>•</span>
                              <span className="text-blue-400">
                                {modulo.completedCount}/{modulo.totalClases}
                              </span>
                            </span>
                            <span className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                              {modulo.titulo}
                            </span>
                          </div>
                          {isModuleUnlocked && (
                            <span className="text-xs text-slate-400 shrink-0">
                              {isExpanded ? '▲' : '▼'}
                            </span>
                          )}
                        </button>

                        {isExpanded && isModuleUnlocked && modulo.clases && (
                          <div className="flex flex-col border-t border-white/5 bg-slate-950/50">
                            {getSortedClases(modulo).map((clase, j) => {
                              const isCurrent = activeLessonId === clase.id;
                              const isClassCompleted = selectedCourse.completedLessons
                                ? selectedCourse.completedLessons.includes(clase.id)
                                : false;
                              const isClassUnlocked = checkIsUnlocked(clase);

                              if (!isClassUnlocked) {
                                return (
                                  <div
                                    key={clase.id}
                                    className="flex items-start gap-3 p-3 text-xs text-slate-500 cursor-not-allowed opacity-60"
                                  >
                                    <span className="mt-0.5 shrink-0">🔒</span>
                                    <span className="truncate">
                                      {j + 1}. {clase.titulo}
                                    </span>
                                  </div>
                                );
                              }

                              return (
                                <button
                                  key={clase.id}
                                  type="button"
                                  onClick={() => onSelectLesson(clase.id, cp.id)}
                                  className={`w-full flex items-start gap-3 p-3 text-left text-xs sm:text-sm transition-all cursor-pointer border-l-2 ${
                                    isCurrent
                                      ? 'bg-blue-500/15 border-blue-500 text-white font-bold'
                                      : 'border-transparent hover:bg-white/[0.04] text-slate-300 font-medium'
                                  }`}
                                >
                                  <div className="mt-0.5 shrink-0">
                                    {isClassCompleted ? (
                                      <span className="w-4 h-4 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center text-[10px] font-bold">
                                        ✓
                                      </span>
                                    ) : (
                                      <span
                                        className={`w-4 h-4 rounded-full border flex items-center justify-center text-[9px] ${
                                          isCurrent
                                            ? 'border-blue-400 text-blue-400 bg-blue-500/20'
                                            : 'border-slate-500 text-slate-400'
                                        }`}
                                      >
                                        ▶
                                      </span>
                                    )}
                                  </div>
                                  <span className="line-clamp-2 leading-snug">
                                    {j + 1}. {clase.titulo}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
