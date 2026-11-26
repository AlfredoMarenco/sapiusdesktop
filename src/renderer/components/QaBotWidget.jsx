import React, { useState, useEffect, useRef } from 'react';

/**
 * QaBotWidget
 * Widget flotante para QA en tiempo real dentro de Sapius Desktop.
 * Inspirado en la implementación de Sapius 2 y Eladora.
 */
export default function QaBotWidget({ 
  currentServer, 
  user, 
  macAddress, 
  currentView, 
  activeTab, 
  selectedCourse,
  appVersion,
  onServerChange
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTabName, setActiveTabName] = useState('report'); // 'report' | 'logs' | 'env'
  const [defectType, setDefectType] = useState('visual_bug'); // visual_bug, broken_action, api_error, improvement
  const [severity, setSeverity] = useState('medium'); // low, medium, high, critical
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [logs, setLogs] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitFeedback, setSubmitFeedback] = useState(null);

  // Escuchar errores de consola en caliente
  useEffect(() => {
    const originalConsoleError = console.error;
    const originalConsoleWarn = console.warn;

    console.error = (...args) => {
      try {
        const message = args.map(arg => (typeof arg === 'object' ? JSON.stringify(arg) : String(arg))).join(' ');
        setLogs(prev => [...prev.slice(-19), { type: 'error', time: new Date().toLocaleTimeString(), message }]);
      } catch (e) {}
      originalConsoleError.apply(console, args);
    };

    console.warn = (...args) => {
      try {
        const message = args.map(arg => (typeof arg === 'object' ? JSON.stringify(arg) : String(arg))).join(' ');
        setLogs(prev => [...prev.slice(-19), { type: 'warn', time: new Date().toLocaleTimeString(), message }]);
      } catch (e) {}
      originalConsoleWarn.apply(console, args);
    };

    return () => {
      console.error = originalConsoleError;
      console.warn = originalConsoleWarn;
    };
  }, []);

  const handleSendReport = async (e) => {
    e.preventDefault();
    if (!description.trim()) return;

    setIsSubmitting(true);
    setSubmitFeedback(null);

    const reportData = {
      title: title.trim() || `Reporte QA Desktop - ${defectType}`,
      description: description.trim(),
      defect_type: defectType,
      severity,
      app_version: appVersion,
      platform: 'Electron Desktop',
      current_server: currentServer,
      mac_address: macAddress,
      user_email: user?.email || user?.username || 'No autenticado',
      user_name: user?.nombre_completo || 'N/A',
      current_view: currentView,
      active_tab: activeTab,
      selected_course_id: selectedCourse?.id || null,
      console_logs: logs.slice(-10),
      timestamp: new Date().toISOString()
    };

    try {
      if (window.sapiusAPI?.logToServer) {
        window.sapiusAPI.logToServer(`[QA BOT] Reporte enviado: ${title} (${defectType})`, 'INFO');
      }

      // Intentar enviar al endpoint de QA dedicado en Sapius 2
      let sentToBackend = false;
      if (window.sapiusAPI?.apiPost) {
        try {
          const res = await window.sapiusAPI.apiPost('/electron/qa-report', reportData);
          if (res?.success) sentToBackend = true;
        } catch (err) {}
      }

      // Guardar también copia local en localStorage para trazabilidad
      const existingReports = JSON.parse(localStorage.getItem('sapius_qa_local_reports') || '[]');
      existingReports.unshift(reportData);
      localStorage.setItem('sapius_qa_local_reports', JSON.stringify(existingReports.slice(0, 30)));

      setSubmitFeedback({
        type: 'success',
        text: sentToBackend 
          ? '¡Reporte registrado y enviado con éxito al servidor!' 
          : '¡Reporte guardado localmente en logs del sistema!'
      });
      setTitle('');
      setDescription('');
      setTimeout(() => {
        setSubmitFeedback(null);
        setIsOpen(false);
      }, 2000);
    } catch (error) {
      setSubmitFeedback({
        type: 'error',
        text: 'Error al enviar reporte: ' + (error.message || 'Desconocido')
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const isDevServer = currentServer.includes('test.sapius.com.mx') || currentServer.includes('127.0.0.1') || currentServer.includes('localhost');

  return (
    <div className="fixed bottom-5 right-5 z-[9990] font-sans text-xs">
      {/* Botón Flotante Disparador */}
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-2xl shadow-2xl transition-all duration-300 hover:scale-105 active:scale-95 cursor-pointer border ${
            isDevServer 
              ? 'bg-amber-500/90 hover:bg-amber-500 text-slate-950 font-black border-amber-300/40 shadow-amber-500/20' 
              : 'bg-slate-900/95 hover:bg-slate-800 text-white font-bold border-white/10 shadow-black/40'
          }`}
          title="Bot QA / Reportar Incidencia"
        >
          <span className="text-base animate-pulse">🤖</span>
          <span className="tracking-wide">QA Bot</span>
          <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
            isDevServer ? 'bg-slate-950 text-amber-300' : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
          }`}>
            {isDevServer ? 'DEV' : 'PROD'}
          </span>
          {logs.some(l => l.type === 'error') && (
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping"></span>
          )}
        </button>
      )}

      {/* Ventana Modal del Bot QA */}
      {isOpen && (
        <div className="w-[360px] sm:w-[420px] bg-slate-900/95 border border-white/10 rounded-3xl shadow-2xl backdrop-blur-2xl text-slate-100 overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10 bg-slate-950/60">
            <div className="flex items-center gap-2.5">
              <span className="text-lg">🤖</span>
              <div>
                <h3 className="font-extrabold text-sm tracking-tight text-white flex items-center gap-2">
                  Bot QA en Tiempo Real
                  <span className="text-[10px] font-bold text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded-full border border-amber-400/20">
                    Sapius 2
                  </span>
                </h3>
                <p className="text-[10px] text-slate-400 truncate max-w-[220px]">
                  {currentServer}
                </p>
              </div>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/5 transition-colors"
            >
              ✕
            </button>
          </div>

          {/* Switch Rápido de Entornos */}
          <div className="px-5 py-2.5 bg-white/[0.02] border-b border-white/5 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-400">Servidor activo:</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onServerChange('https://test.sapius.com.mx')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold transition-all ${
                  currentServer.includes('test.sapius.com.mx')
                    ? 'bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/20'
                    : 'bg-white/5 hover:bg-white/10 text-slate-300'
                }`}
              >
                TEST (sapius2)
              </button>
              <button
                type="button"
                onClick={() => onServerChange('https://sapius.com.mx')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold transition-all ${
                  currentServer.includes('https://sapius.com.mx') && !currentServer.includes('test')
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/20'
                    : 'bg-white/5 hover:bg-white/10 text-slate-300'
                }`}
              >
                PROD
              </button>
            </div>
          </div>

          {/* Navegación por pestañas del Widget */}
          <div className="flex border-b border-white/5 px-5 pt-2 gap-4 text-[11px] font-bold">
            <button
              onClick={() => setActiveTabName('report')}
              className={`pb-2 border-b-2 transition-all ${
                activeTabName === 'report' ? 'border-amber-400 text-amber-400' : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Nuevo Reporte
            </button>
            <button
              onClick={() => setActiveTabName('logs')}
              className={`pb-2 border-b-2 transition-all flex items-center gap-1.5 ${
                activeTabName === 'logs' ? 'border-amber-400 text-amber-400' : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Consola
              {logs.length > 0 && (
                <span className="px-1.5 py-0.2 bg-white/10 text-[9px] rounded-full">
                  {logs.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTabName('env')}
              className={`pb-2 border-b-2 transition-all ${
                activeTabName === 'env' ? 'border-amber-400 text-amber-400' : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Contexto
            </button>
          </div>

          {/* Contenido según pestaña */}
          <div className="p-5 max-h-[360px] overflow-y-auto">
            {activeTabName === 'report' && (
              <form onSubmit={handleSendReport} className="flex flex-col gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    Tipo de Incidencia
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { id: 'visual_bug', label: '🎨 Diseño / Visual' },
                      { id: 'broken_action', label: '⚠️ Botón / Acción rota' },
                      { id: 'api_error', label: '🔌 Error de Servidor/API' },
                      { id: 'improvement', label: '💡 Mejora sugerida' }
                    ].map(t => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setDefectType(t.id)}
                        className={`py-1.5 px-2 rounded-xl text-[10px] font-semibold text-left border transition-all ${
                          defectType === t.id
                            ? 'bg-amber-400/10 border-amber-400/40 text-amber-300'
                            : 'bg-white/[0.02] border-white/5 text-slate-400 hover:bg-white/5'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    Título Breve
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. El botón de temario se desalinea al colapsar"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full py-2 px-3 bg-slate-950/50 border border-white/10 rounded-xl text-white text-xs focus:outline-none focus:border-amber-400/50"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    Descripción del Fallo / Feedback
                  </label>
                  <textarea
                    rows={3}
                    required
                    placeholder="Describe lo que ocurre y cómo replicarlo..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full py-2 px-3 bg-slate-950/50 border border-white/10 rounded-xl text-white text-xs focus:outline-none focus:border-amber-400/50 resize-none"
                  />
                </div>

                {submitFeedback && (
                  <div className={`p-2.5 rounded-xl text-[11px] font-bold border ${
                    submitFeedback.type === 'success'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  }`}>
                    {submitFeedback.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-2.5 px-4 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-black rounded-xl text-xs cursor-pointer transition-all shadow-md shadow-amber-500/10 active:scale-[0.98]"
                >
                  {isSubmitting ? 'Enviando Reporte...' : 'Enviar Reporte en Vivo'}
                </button>
              </form>
            )}

            {activeTabName === 'logs' && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between pb-1 border-b border-white/5">
                  <span className="text-[10px] font-bold text-slate-400">Captura de consola reciente:</span>
                  <button
                    onClick={() => setLogs([])}
                    className="text-[10px] text-slate-500 hover:text-slate-300"
                  >
                    Limpiar
                  </button>
                </div>
                {logs.length === 0 ? (
                  <p className="text-slate-500 text-center py-6 italic text-[11px]">
                    No se han registrado advertencias ni errores de consola en esta sesión.
                  </p>
                ) : (
                  <div className="flex flex-col gap-1.5 font-mono text-[10px]">
                    {logs.map((log, idx) => (
                      <div
                        key={idx}
                        className={`p-2 rounded-lg border leading-relaxed break-words ${
                          log.type === 'error'
                            ? 'bg-rose-500/10 border-rose-500/20 text-rose-300'
                            : 'bg-amber-500/10 border-amber-500/20 text-amber-300'
                        }`}
                      >
                        <span className="opacity-60 text-[9px] mr-1">[{log.time}]</span>
                        {log.message}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTabName === 'env' && (
              <div className="space-y-2 text-[11px]">
                <div className="bg-slate-950/40 p-2.5 rounded-xl border border-white/5 space-y-1">
                  <div className="text-slate-400 text-[10px] uppercase font-bold">Diagnóstico de Entorno</div>
                  <div className="flex justify-between py-0.5 border-b border-white/5">
                    <span className="text-slate-400">Versión App:</span>
                    <span className="font-mono text-white font-bold">{appVersion}</span>
                  </div>
                  <div className="flex justify-between py-0.5 border-b border-white/5">
                    <span className="text-slate-400">Dirección MAC:</span>
                    <span className="font-mono text-white">{macAddress || 'Consultando...'}</span>
                  </div>
                  <div className="flex justify-between py-0.5 border-b border-white/5">
                    <span className="text-slate-400">Vista Activa:</span>
                    <span className="text-amber-300 font-semibold">{currentView}</span>
                  </div>
                  <div className="flex justify-between py-0.5 border-b border-white/5">
                    <span className="text-slate-400">Sección:</span>
                    <span className="text-slate-200">{activeTab || 'N/A'}</span>
                  </div>
                  <div className="flex justify-between py-0.5">
                    <span className="text-slate-400">Usuario:</span>
                    <span className="text-slate-200 truncate max-w-[170px]">{user?.nombre_completo || 'No logueado'}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
