import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Phone,
  ShieldCheck,
  User,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import {
  ListingVerificationRecord,
  VERIFICATION_PROOF_KIND_LABELS,
  VERIFICATION_STATUS_LABELS,
  VerificationProofImage,
} from '../types';
import {
  fetchProofsForListingFromFirestore,
  formatExactTimestampEs,
  formatStopwatchMs,
  loadProofsForListingFromIdb,
} from '../lib/verifications';
import { normalizeSafeListingUrl } from '../lib/listingFilters';

interface VerificationProofModalProps {
  open: boolean;
  verification: ListingVerificationRecord | null;
  localProofs: VerificationProofImage[];
  listingTitle?: string;
  onClose: () => void;
}

export function VerificationProofModal({
  open,
  verification,
  localProofs,
  listingTitle,
  onClose,
}: VerificationProofModalProps) {
  const [cloudProofs, setCloudProofs] = useState<VerificationProofImage[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [zoomImage, setZoomImage] = useState<VerificationProofImage | null>(null);

  useEffect(() => {
    if (!open || !verification) {
      setCloudProofs([]);
      setZoomImage(null);
      return;
    }
    let cancelled = false;
    setLoadingCloud(true);
    void Promise.all([
      loadProofsForListingFromIdb(verification.listingId),
      fetchProofsForListingFromFirestore(verification.listingId),
    ])
      .then(([idbRows, cloudRows]) => {
        if (!cancelled) {
          const map = new Map<string, VerificationProofImage>();
          for (const p of idbRows) map.set(p.id, p);
          for (const p of cloudRows) map.set(p.id, p);
          setCloudProofs(Array.from(map.values()));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCloud(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, verification]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomImage) setZoomImage(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, zoomImage, onClose]);

  if (!open || !verification) return null;

  // Merge cloud + local proofs uniquely
  const mergedMap = new Map<string, VerificationProofImage>();
  for (const p of localProofs) mergedMap.set(p.id, p);
  for (const p of cloudProofs) mergedMap.set(p.id, p);
  const proofs = Array.from(mergedMap.values()).sort((a, b) =>
    b.uploadedAt.localeCompare(a.uploadedAt)
  );

  // Pull unmasked phone only from protected proof records (never from public badge metadata)
  const verifiedPhone =
    proofs.find((p) => p.seenPhone && p.seenPhone.trim())?.seenPhone ||
    verification.seenPhoneMasked ||
    '';

  const safeUrl = normalizeSafeListingUrl(verification.checkedUrl);

  const statusConfig =
    verification.status === 'publicado'
      ? {
          bg: 'bg-[#e6f7ef] border-[#9ae0be] text-[#0b7a4b]',
          icon: CheckCircle2,
        }
      : verification.status === 'no_disponible'
      ? {
          bg: 'bg-[#fef2f2] border-[#fecaca] text-[#b91c1c]',
          icon: XCircle,
        }
      : {
          bg: 'bg-[#fffbeb] border-[#fde68a] text-[#b45309]',
          icon: AlertTriangle,
        };
  const StatusIcon = statusConfig.icon;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06143d]/65 p-3 backdrop-blur-[1px] sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Prueba de verificación del anuncio"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-[#d6dee8] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-[#e2e8f0] bg-white px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-[#0b7a4b] uppercase">
                <ShieldCheck className="h-4 w-4" />
                Prueba de verificación
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-bold ${statusConfig.bg}`}
              >
                <StatusIcon className="h-3 w-3" />
                {VERIFICATION_STATUS_LABELS[verification.status]}
              </span>
            </div>
            <h2 className="mt-1 truncate font-display text-lg font-extrabold text-[#06143d]">
              {listingTitle || `Anuncio Ref. ${verification.rastreaReference || verification.listingId}`}
            </h2>
            <p className="mt-0.5 text-xs text-[#64748b]">
              Ref. RastreaPisos:{' '}
              <strong className="font-mono text-[#06143d]">
                {verification.rastreaReference || '—'}
              </strong>{' '}
              · Ref. portal:{' '}
              <strong className="font-mono text-[#06143d]">
                {verification.portalRef || 'No indicada'}
              </strong>{' '}
              ({verification.portal || 'Portal'})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar prueba de verificación"
            className="rounded-lg p-1.5 text-[#64748b] hover:bg-[#f4f6f9] hover:text-[#06143d]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {/* Exact Audit Timestamps */}
          <section className="rounded-xl border border-[#dce3ec] bg-[#f8fafc] p-4">
            <h3 className="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-[#06143d] uppercase">
              <CalendarClock className="h-4 w-4 text-[#0073b7]" />
              Registro exacto de fecha y hora
            </h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-[#e2e8f0] bg-white px-3 py-2.5">
                <p className="text-[11px] font-semibold text-[#64748b]">
                  Inicio de jornada
                </p>
                <p className="mt-0.5 text-xs font-extrabold text-[#06143d] tabular-nums">
                  {formatExactTimestampEs(verification.sessionStartedAt)}
                </p>
              </div>
              <div className="rounded-lg border border-[#bae6fd] bg-[#f0f9ff] px-3 py-2.5">
                <p className="text-[11px] font-semibold text-[#0369a1]">
                  Pulsó «Entrar al anuncio»
                </p>
                <p className="mt-0.5 text-xs font-extrabold text-[#0c4a6e] tabular-nums">
                  {formatExactTimestampEs(verification.clickedAdAt)}
                </p>
              </div>
              <div className="rounded-lg border border-[#a7f3d0] bg-[#ecfdf5] px-3 py-2.5">
                <p className="text-[11px] font-semibold text-[#047857]">
                  Verificación registrada
                </p>
                <p className="mt-0.5 text-xs font-extrabold text-[#064e3b] tabular-nums">
                  {formatExactTimestampEs(verification.verifiedAt)}
                </p>
              </div>
            </div>
            <p className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#475569]">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-[#64748b]" />
                Verificado por{' '}
                <strong className="text-[#06143d]">
                  {verification.verifierName}
                </strong>
              </span>
              {typeof verification.verificationDurationMs === 'number' && (
                <span className="inline-flex items-center gap-1.5 rounded border border-[#bae6fd] bg-[#f0f9ff] px-2 py-0.5 font-mono text-[11px] font-bold text-[#0369a1] tabular-nums">
                  Tiempo en verificar: {formatStopwatchMs(verification.verificationDurationMs)}
                </span>
              )}
            </p>
          </section>

          {/* Verified Contact Data & Checklist */}
          <section className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 rounded-xl border border-[#dce3ec] p-4">
              <h3 className="text-xs font-extrabold tracking-wide text-[#06143d] uppercase">
                Datos comprobados en el anuncio
              </h3>
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[#64748b]">
                    <User className="h-3.5 w-3.5" /> Anunciante
                  </span>
                  <strong className="text-[#06143d]">
                    {verification.advertiserNameConfirmed
                      ? verification.seenAdvertiserName || 'Confirmado'
                      : 'No aparecía nombre'}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[#64748b]">
                    <Phone className="h-3.5 w-3.5" /> Teléfono visto
                  </span>
                  <strong className="font-mono text-[#06143d] tabular-nums">
                    {verification.phoneConfirmed
                      ? verifiedPhone || 'Confirmado'
                      : 'No visible'}
                  </strong>
                </div>
                {safeUrl && (
                  <div className="pt-1">
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 break-all text-xs font-bold text-[#0073b7] hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      <span>Abrir URL verificada en portal</span>
                    </a>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-[#dce3ec] p-4">
              <h3 className="text-xs font-extrabold tracking-wide text-[#06143d] uppercase">
                Requisitos de la captura
              </h3>
              <ul className="space-y-1.5 text-xs">
                <li className="flex items-center gap-2">
                  {verification.hasUrlVisible ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0b7a4b]" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-[#94a3b8]" />
                  )}
                  <span className={verification.hasUrlVisible ? 'font-semibold text-[#06143d]' : 'text-[#64748b]'}>
                    URL del anuncio abierta visible arriba
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  {verification.hasDateTimeVisible ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0b7a4b]" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-[#94a3b8]" />
                  )}
                  <span className={verification.hasDateTimeVisible ? 'font-semibold text-[#06143d]' : 'text-[#64748b]'}>
                    Fecha y hora del ordenador visibles abajo
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  {verification.hasContactVisible ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0b7a4b]" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-[#94a3b8]" />
                  )}
                  <span className={verification.hasContactVisible ? 'font-semibold text-[#06143d]' : 'text-[#64748b]'}>
                    Sección de anunciante y teléfono visibles
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  {verification.whatsappChecked ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0b7a4b]" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-[#94a3b8]" />
                  )}
                  <span className={verification.whatsappChecked ? 'font-semibold text-[#065f46]' : 'text-[#64748b]'}>
                    Conversación de WhatsApp Web adjuntada
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  {verification.confirmedParticular ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0b7a4b]" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-[#94a3b8]" />
                  )}
                  <span className={verification.confirmedParticular ? 'font-semibold text-[#065f46]' : 'text-[#64748b]'}>
                    Confirmado: es particular
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  {verification.visitsAllowed ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0b7a4b]" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-[#94a3b8]" />
                  )}
                  <span className={verification.visitsAllowed ? 'font-semibold text-[#065f46]' : 'text-[#64748b]'}>
                    Confirmado: se puede visitar
                  </span>
                </li>
              </ul>
            </div>
          </section>

          {(typeof verification.adExists === 'boolean' ||
            typeof verification.hasPhotos === 'boolean' ||
            typeof verification.phoneMatchesListing === 'boolean' ||
            typeof verification.advertiserNameMatchesListing === 'boolean' ||
            typeof verification.priceMatchesListing === 'boolean' ||
            typeof verification.templateSent === 'boolean') && (
            <section className="rounded-xl border border-[#dce3ec] bg-[#f8fafc] p-4">
              <h3 className="mb-2.5 text-xs font-extrabold tracking-wide text-[#06143d] uppercase">
                Resumen del checklist de verificación
              </h3>
              <div className="grid gap-2 text-xs sm:grid-cols-2">
                {typeof verification.adExists === 'boolean' && (
                  <div className="flex items-center justify-between rounded-lg border border-[#e2e8f0] bg-white px-3 py-2">
                    <span className="text-[#475569]">¿Existe / existió el anuncio?</span>
                    <strong className={verification.adExists ? 'text-[#0b7a4b]' : 'text-[#dc2626]'}>
                      {verification.adExists ? 'SÍ' : 'NO'}
                    </strong>
                  </div>
                )}
                {typeof verification.hasPhotos === 'boolean' && (
                  <div className="flex items-center justify-between rounded-lg border border-[#e2e8f0] bg-white px-3 py-2">
                    <span className="text-[#475569]">¿Tiene fotos el anuncio?</span>
                    <strong className={verification.hasPhotos ? 'text-[#0b7a4b]' : 'text-[#64748b]'}>
                      {verification.hasPhotos
                        ? `SÍ (${verification.photosCount ?? 0})`
                        : 'NO'}
                    </strong>
                  </div>
                )}
                {typeof verification.phoneMatchesListing === 'boolean' && (
                  <div className="flex items-center justify-between rounded-lg border border-[#e2e8f0] bg-white px-3 py-2">
                    <span className="text-[#475569]">¿Teléfono coincide?</span>
                    <strong
                      className={
                        verification.phoneMatchesListing ? 'text-[#0b7a4b]' : 'text-[#b45309]'
                      }
                    >
                      {verification.phoneMatchesListing ? 'SÍ' : 'NO'}
                    </strong>
                  </div>
                )}
                {typeof verification.advertiserNameMatchesListing === 'boolean' && (
                  <div className="flex items-center justify-between rounded-lg border border-[#e2e8f0] bg-white px-3 py-2">
                    <span className="text-[#475569]">¿Nombre propietario coincide?</span>
                    <strong
                      className={
                        verification.advertiserNameMatchesListing
                          ? 'text-[#0b7a4b]'
                          : 'text-[#b45309]'
                      }
                    >
                      {verification.advertiserNameMatchesListing ? 'SÍ' : 'NO'}
                    </strong>
                  </div>
                )}
                {typeof verification.priceMatchesListing === 'boolean' && (
                  <div className="flex items-center justify-between rounded-lg border border-[#e2e8f0] bg-white px-3 py-2">
                    <span className="text-[#475569]">¿Precio coincide?</span>
                    <strong
                      className={
                        verification.priceMatchesListing ? 'text-[#0b7a4b]' : 'text-[#dc2626]'
                      }
                    >
                      {verification.priceMatchesListing
                        ? 'SÍ'
                        : verification.newPriceSeen
                        ? `NO · Nuevo: ${verification.newPriceSeen} €/mes`
                        : 'NO'}
                    </strong>
                  </div>
                )}
                {typeof verification.templateSent === 'boolean' && (
                  <div className="flex items-center justify-between rounded-lg border border-[#e2e8f0] bg-white px-3 py-2">
                    <span className="text-[#475569]">Plantilla «¿visita / particular?»</span>
                    <strong className={verification.templateSent ? 'text-[#0b7a4b]' : 'text-[#64748b]'}>
                      {verification.templateSent ? 'SÍ' : 'NO'}
                    </strong>
                  </div>
                )}
              </div>
            </section>
          )}

          {verification.notes && (
            <section className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-4 py-3 text-xs">
              <p className="font-bold text-[#06143d]">Observaciones del verificador:</p>
              <p className="mt-1 whitespace-pre-wrap text-[#475569]">
                {verification.notes}
              </p>
            </section>
          )}

          {/* Proof Screenshots Gallery */}
          <section>
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-[#06143d] uppercase">
                <ImageIcon className="h-4 w-4 text-[#ff4d36]" />
                Capturas de pantalla adjuntas ({proofs.length})
              </h3>
              {loadingCloud && (
                <span className="inline-flex items-center gap-1 text-[11px] text-[#64748b]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Cargando pruebas...
                </span>
              )}
            </div>

            {proofs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#cbd5e1] bg-[#f8fafc] p-6 text-center text-xs text-[#64748b]">
                {loadingCloud
                  ? 'Buscando capturas guardadas...'
                  : 'No hay capturas de imagen cargadas todavía para esta verificación.'}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {proofs.map((proof) => (
                  <div
                    key={proof.id}
                    className="overflow-hidden rounded-xl border border-[#dce3ec] bg-white"
                  >
                    <button
                      type="button"
                      onClick={() => setZoomImage(proof)}
                      className="group relative block aspect-video w-full overflow-hidden bg-slate-100"
                    >
                      <img
                        src={proof.dataUrl}
                        alt={proof.caption || VERIFICATION_PROOF_KIND_LABELS[proof.kind]}
                        className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                      <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md bg-[#06143d]/80 px-2 py-1 text-[10px] font-bold text-white">
                        <ZoomIn className="h-3 w-3" />
                        Ampliar
                      </span>
                    </button>
                    <div className="px-3 py-2 text-xs">
                      <p className="font-bold text-[#06143d]">
                        {VERIFICATION_PROOF_KIND_LABELS[proof.kind]}
                      </p>
                      {proof.caption && (
                        <p className="mt-0.5 text-[#475569]">{proof.caption}</p>
                      )}
                      <p className="mt-1 text-[10px] text-[#64748b] tabular-nums">
                        Subida: {formatExactTimestampEs(proof.uploadedAt)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="flex justify-end border-t border-[#e2e8f0] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg bg-[#06143d] px-5 text-xs font-bold text-white hover:bg-[#102766]"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>

      {/* Fullscreen Lightbox */}
      {zoomImage && (
        <div
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-black/90 p-3 sm:p-6"
          onClick={(e) => {
            e.stopPropagation();
            setZoomImage(null);
          }}
        >
          <div className="mb-3 flex w-full max-w-6xl items-center justify-between gap-3 text-white">
            <div className="min-w-0 text-xs">
              <p className="truncate font-bold">
                {VERIFICATION_PROOF_KIND_LABELS[zoomImage.kind]}
                {zoomImage.caption ? ` · ${zoomImage.caption}` : ''}
              </p>
              <p className="text-[11px] text-white/75 tabular-nums">
                {formatExactTimestampEs(zoomImage.uploadedAt)} ·{' '}
                {zoomImage.width}×{zoomImage.height}px
              </p>
            </div>
            <button
              type="button"
              onClick={() => setZoomImage(null)}
              aria-label="Cerrar imagen ampliada"
              className="rounded-lg bg-white/15 p-2 text-white hover:bg-white/25"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <img
            src={zoomImage.dataUrl}
            alt={zoomImage.caption || 'Captura ampliada'}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82vh] max-w-full rounded-lg object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
