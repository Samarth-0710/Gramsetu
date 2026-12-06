import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Crop,
  Mic,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  ASSISTANT_DOC_SLOTS,
  SAMPLE_ASSISTANT_DOCUMENTS,
  isPlausiblePersonName,
  mergeAadhaarSides,
  parseDocumentFields,
  runDocumentOcr,
} from '../../utils/documentExtractor.js';
import { t } from '../../utils/i18nDictionary.js';

function createDefaultSamplePhoto() {
  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = 280;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e7f5ee';
  ctx.fillRect(0, 0, 240, 280);
  ctx.fillStyle = '#155e47';
  ctx.beginPath();
  ctx.arc(120, 96, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(120, 224, 72, 68, 0, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#0d4032';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Applicant Photo', 120, 266);
  return canvas.toDataURL('image/png');
}

export default function DocumentUploader({
  lang,
  backendUrl,
  scheme,
  documents,
  onDocumentsChange,
  photoDataUrl,
  onPhotoChange,
  onConfirmAndAutoFill,
  onSkipDocsToVoice,
  onResolveMismatch,
  onBack,
  embeddedInForm = false,
  confirmBtnLabel,
}) {
  const [busySlot, setBusySlot] = useState('');
  const [rawPhotoSrc, setRawPhotoSrc] = useState('');
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffsetX, setCropOffsetX] = useState(0);
  const [cropOffsetY, setCropOffsetY] = useState(0);
  const [mismatchReport, setMismatchReport] = useState(null);
  const [resolvedNote, setResolvedNote] = useState('');

  // Camera capture modal state
  const [cameraTargetSlot, setCameraTargetSlot] = useState('');
  const [cameraError, setCameraError] = useState('');
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const cropCanvasRef = useRef(null);
  const captureInputRefs = useRef({});
  const documentsRef = useRef(documents);

  useEffect(() => {
    documentsRef.current = documents;
  }, [documents]);

  // Show ONLY documents required for the selected scheme
  const visibleDocSlots = useMemo(() => {
    const allowedKeys = scheme?.docSlots;
    if (Array.isArray(allowedKeys) && allowedKeys.length) {
      return ASSISTANT_DOC_SLOTS.filter(slot => allowedKeys.includes(slot.key));
    }
    return ASSISTANT_DOC_SLOTS;
  }, [scheme?.docSlots]);

  useEffect(() => {
    const docList = Object.entries(documents || {});
    if (docList.length < 2) {
      setMismatchReport(null);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch(`${backendUrl}/api/check-mismatch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ documents }),
        });
        if (!resp.ok) throw new Error('Backend mismatch check unavailable');
        const data = await resp.json();
        if (!cancelled) {
          setMismatchReport((data?.checked_names_count ?? 2) >= 2 ? data : null);
        }
      } catch {
        const compactName = str => String(str || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const ocrCanonName = str => compactName(str).replace(/[i1]/g, 'l').replace(/0/g, 'o');
        const nameChecks = [
          { field: 'full_name', keys: ['full_name', 'name'] },
          { field: 'father_spouse_name', keys: ['father_spouse_name', 'father_name', 'spouse_name'] },
          { field: 'mother_name', keys: ['mother_name'] },
        ];
        const discrepancies = [];
        let maxCompared = 0;

        for (const check of nameChecks) {
          const entries = docList
            .map(([k, d]) => {
              const fields = d?.fields || {};
              const raw = check.keys.map(key => String(fields[key] || '').trim()).find(Boolean) || '';
              return { k, v: raw };
            })
            .filter(item => item.v && isPlausiblePersonName(item.v, { allowSingleLowercase: true }));
          maxCompared = Math.max(maxCompared, entries.length);
          if (entries.length >= 2) {
            const base = compactName(entries[0].v);
            const baseOcr = ocrCanonName(entries[0].v);
            for (let i = 1; i < entries.length; i++) {
              const cur = compactName(entries[i].v);
              const curOcr = ocrCanonName(entries[i].v);
              const sameLongOcr = Math.min(base.length, cur.length) >= 7 && base[0] === cur[0] && baseOcr === curOcr;
              if (cur !== base && !sameLongOcr) {
                discrepancies.push({
                  field: check.field,
                  docA: entries[0].k,
                  valueA: entries[0].v,
                  docB: entries[i].k,
                  valueB: entries[i].v,
                  issue: 'Name change / spelling discrepancy detected',
                });
              }
            }
          }
        }
        if (maxCompared < 2) {
          if (!cancelled) setMismatchReport(null);
          return;
        }
        if (!cancelled) {
          setMismatchReport({ has_mismatch: discrepancies.length > 0, mismatches: discrepancies, checked_names_count: maxCompared });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [documents, backendUrl]);

  useEffect(() => {
    if (!rawPhotoSrc || !cropCanvasRef.current) return;
    const img = new Image();
    img.onload = () => {
      const canvas = cropCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const cw = canvas.width;
      const ch = canvas.height;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cw, ch);

      const baseScale = Math.max(cw / img.width, ch / img.height);
      const scale = baseScale * cropZoom;
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      const dx = (cw - drawW) / 2 + cropOffsetX;
      const dy = (ch - drawH) / 2 + cropOffsetY;
      ctx.drawImage(img, dx, dy, drawW, drawH);
      onPhotoChange(canvas.toDataURL('image/png'));
    };
    img.src = rawPhotoSrc;
  }, [rawPhotoSrc, cropZoom, cropOffsetX, cropOffsetY]);

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, []);

  function stopCameraStream() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
  }

  async function openCameraForSlot(slotKey) {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      captureInputRefs.current[slotKey]?.click();
      return;
    }
    setCameraTargetSlot(slotKey);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: slotKey === 'photo' ? 'user' : 'environment' },
      });
      streamRef.current = stream;
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 40);
    } catch (err) {
      setCameraError(err?.message || 'Camera unavailable. Use the mobile camera input or Upload File.');
      stopCameraStream();
    }
  }

  function closeCameraModal() {
    stopCameraStream();
    setCameraTargetSlot('');
    setCameraError('');
  }

  function snapCameraPhoto() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    const dataUrl = canvas.toDataURL('image/png');
    const target = cameraTargetSlot;
    closeCameraModal();

    if (target === 'photo') {
      setRawPhotoSrc(dataUrl);
      return;
    }
    canvas.toBlob(async blob => {
      if (!blob) return;
      const file = new File([blob], `${target}_camera_capture.png`, { type: 'image/png' });
      if (target === 'aadhaar_front') {
        await handleAadhaarSideUpload('front', file);
      } else if (target === 'aadhaar_back') {
        await handleAadhaarSideUpload('back', file);
      } else {
        await handleFileUpload(target, file);
      }
    }, 'image/png');
  }

  async function handleAadhaarSideUpload(side, file) {
    if (!file) return;
    closeCameraModal();
    setBusySlot(`aadhaar_${side}`);
    setResolvedNote('');
    try {
      const parsed = await runDocumentOcr(file, 'aadhaar', backendUrl);
      const currentDocs = documentsRef.current || {};
      const existingAadhaar = currentDocs.aadhaar || {};
      const nextFront = side === 'front' ? parsed : existingAadhaar.front || null;
      const nextBack = side === 'back' ? parsed : existingAadhaar.back || null;
      const merged = mergeAadhaarSides(nextFront, nextBack);
      onDocumentsChange({ ...currentDocs, aadhaar: merged });
    } finally {
      setBusySlot('');
    }
  }

  async function handleFileUpload(slotKey, file) {
    if (!file) return;
    closeCameraModal();
    setBusySlot(slotKey);
    setResolvedNote('');
    try {
      const parsed = await runDocumentOcr(file, slotKey, backendUrl);
      onDocumentsChange({ ...(documentsRef.current || {}), [slotKey]: parsed });
    } finally {
      setBusySlot('');
    }
  }

  function handleLoadSamplePacket() {
    setResolvedNote('');
    const nextDocs = {};
    for (const slot of visibleDocSlots) {
      if (slot.key === 'aadhaar') {
        const frontSample = SAMPLE_ASSISTANT_DOCUMENTS.aadhaar;
        const backSample = SAMPLE_ASSISTANT_DOCUMENTS.aadhaar_back;
        const frontDoc = frontSample
          ? { ...frontSample, fields: parseDocumentFields(frontSample.rawText, 'aadhaar') }
          : null;
        const backDoc = backSample
          ? { ...backSample, fields: parseDocumentFields(backSample.rawText, 'aadhaar') }
          : null;
        nextDocs.aadhaar = mergeAadhaarSides(frontDoc, backDoc);
        continue;
      }
      const sample = SAMPLE_ASSISTANT_DOCUMENTS[slot.key];
      if (sample) {
        nextDocs[slot.key] = {
          ...sample,
          fields: parseDocumentFields(sample.rawText, slot.key),
        };
      }
    }
    onDocumentsChange(nextDocs);
    const samplePhoto = createDefaultSamplePhoto();
    setRawPhotoSrc(samplePhoto);
    onPhotoChange(samplePhoto);
  }

  function handleEditField(docKey, fieldKey, val) {
    const existing = documents[docKey];
    if (!existing) return;
    onDocumentsChange({
      ...documents,
      [docKey]: {
        ...existing,
        fields: {
          ...existing.fields,
          [fieldKey]: val,
        },
      },
    });
  }

  function handleChooseMismatchOption(mismatch, chosenValue, chosenDoc) {
    // Synchronize the chosen canonical value across all uploaded documents carrying this field & update parent form state
    const nextDocs = { ...(documentsRef.current || {}) };
    for (const [docKey, docVal] of Object.entries(nextDocs)) {
      if (docVal?.fields && Object.prototype.hasOwnProperty.call(docVal.fields, mismatch.field)) {
        nextDocs[docKey] = {
          ...docVal,
          fields: {
            ...docVal.fields,
            [mismatch.field]: chosenValue,
          },
        };
      }
    }
    onDocumentsChange(nextDocs);
    onResolveMismatch?.(mismatch.field, chosenValue, chosenDoc);
    setResolvedNote(`Resolved ${mismatch.field.replace(/_/g, ' ')} to "${chosenValue}" (from ${chosenDoc.toUpperCase()}).`);
  }

  return (
    <div className="gs-tab-stack">
      <section className="gs-card gs-card-hero">
        <div className="gs-section-title-row">
          <div>
            <h3>{t(lang, 'uploadTitle')} — {scheme?.shortName || scheme?.name}</h3>
            <p className="gs-muted">
              Showing only the {visibleDocSlots.length} document(s) + photo needed for {scheme?.name}. Upload a file or take an immediate photo.
            </p>
          </div>
          <button
            type="button"
            className="gs-btn-green-soft"
            onClick={handleLoadSamplePacket}
          >
            <Sparkles size={16} />
            <span>Load Sample Docs</span>
          </button>
        </div>

        <div className="gs-doc-upload-grid">
          {visibleDocSlots.map(slot => {
            const doc = documents[slot.key];
            const isScanning = busySlot === slot.key;
            const fieldEntries = Object.entries(doc?.fields || {});
            return (
              <div key={slot.key} className="gs-doc-slot-card">
                <div className="gs-doc-slot-head">
                  <div>
                    <strong>{slot.label}</strong>
                    <span className="gs-muted-sm">
                      {doc ? `${doc.filename} (${doc.engine})` : 'PDF, JPG, JPEG, or PNG'}
                    </span>
                  </div>
                </div>

                {slot.key === 'aadhaar' ? (
                  <div className="gs-aadhaar-sides">
                    <div className="gs-aadhaar-side-box">
                      <div className="gs-aadhaar-side-head">
                        <strong>Front Photo</strong>
                        <span className="gs-muted-sm">
                          {doc?.front?.filename || 'Name, DOB & Aadhaar No.'}
                        </span>
                      </div>
                      <div className="gs-doc-two-options">
                        <label className="gs-upload-label">
                          <Upload size={14} />
                          <span>{busySlot === 'aadhaar_front' ? 'Scanning…' : 'Upload Front'}</span>
                          <input
                            type="file"
                            accept={slot.accept}
                            className="gs-hidden-input"
                            onChange={e => void handleAadhaarSideUpload('front', e.target.files?.[0])}
                          />
                        </label>
                        <button
                          type="button"
                          className="gs-upload-label gs-camera-btn"
                          onClick={() => void openCameraForSlot('aadhaar_front')}
                        >
                          <Camera size={14} />
                          <span>Take Picture</span>
                        </button>
                        <input
                          ref={el => { captureInputRefs.current.aadhaar_front = el; }}
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="gs-hidden-input"
                          onChange={e => void handleAadhaarSideUpload('front', e.target.files?.[0])}
                        />
                      </div>
                    </div>

                    <div className="gs-aadhaar-side-box">
                      <div className="gs-aadhaar-side-head">
                        <strong>Back Photo</strong>
                        <span className="gs-muted-sm">
                          {doc?.back?.filename || 'Father / Mother Name & Address'}
                        </span>
                      </div>
                      <div className="gs-doc-two-options">
                        <label className="gs-upload-label">
                          <Upload size={14} />
                          <span>{busySlot === 'aadhaar_back' ? 'Scanning…' : 'Upload Back'}</span>
                          <input
                            type="file"
                            accept={slot.accept}
                            className="gs-hidden-input"
                            onChange={e => void handleAadhaarSideUpload('back', e.target.files?.[0])}
                          />
                        </label>
                        <button
                          type="button"
                          className="gs-upload-label gs-camera-btn"
                          onClick={() => void openCameraForSlot('aadhaar_back')}
                        >
                          <Camera size={14} />
                          <span>Take Picture</span>
                        </button>
                        <input
                          ref={el => { captureInputRefs.current.aadhaar_back = el; }}
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="gs-hidden-input"
                          onChange={e => void handleAadhaarSideUpload('back', e.target.files?.[0])}
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="gs-doc-two-options">
                    <label className="gs-upload-label">
                      <Upload size={14} />
                      <span>{isScanning ? 'Scanning…' : 'Upload File'}</span>
                      <input
                        type="file"
                        accept={slot.accept}
                        className="gs-hidden-input"
                        onChange={e => void handleFileUpload(slot.key, e.target.files?.[0])}
                      />
                    </label>

                    <button
                      type="button"
                      className="gs-upload-label gs-camera-btn"
                      onClick={() => void openCameraForSlot(slot.key)}
                    >
                      <Camera size={14} />
                      <span>Take Picture</span>
                    </button>
                    <input
                      ref={el => { captureInputRefs.current[slot.key] = el; }}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="gs-hidden-input"
                      onChange={e => void handleFileUpload(slot.key, e.target.files?.[0])}
                    />
                  </div>
                )}

                {doc && fieldEntries.length > 0 && (
                  <div className="gs-extracted-grid">
                    {fieldEntries.map(([fk, fv]) => (
                      <label key={fk} className="gs-extracted-item">
                        <span>{fk.replace(/_/g, ' ')}</span>
                        <input
                          type="text"
                          className="gs-input gs-input-sm"
                          value={fv}
                          onChange={e => handleEditField(slot.key, fk, e.target.value)}
                        />
                      </label>
                    ))}
                  </div>
                )}

                {doc && fieldEntries.length === 0 && (
                  <p className="gs-muted-sm">Text scanned ({doc.rawText?.length || 0} chars) — fill remaining fields by voice or keyboard.</p>
                )}
              </div>
            );
          })}

          {/* Passport Size Photo / Immediate Camera Capture & Crop */}
          <div className="gs-doc-slot-card">
            <div className="gs-doc-slot-head">
              <div>
                <strong>Passport Size Photo</strong>
                <span className="gs-muted-sm">Upload image or take immediate photo</span>
              </div>
            </div>

            <div className="gs-doc-two-options">
              <label className="gs-upload-label">
                <Upload size={14} />
                <span>Upload File</span>
                <input
                  type="file"
                  accept="image/*"
                  className="gs-hidden-input"
                  onChange={e => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => setRawPhotoSrc(String(reader.result || ''));
                    reader.readAsDataURL(file);
                  }}
                />
              </label>

              <button
                type="button"
                className="gs-upload-label gs-camera-btn"
                onClick={() => void openCameraForSlot('photo')}
              >
                <Camera size={14} />
                <span>Take Picture</span>
              </button>
              <input
                ref={el => { captureInputRefs.current.photo = el; }}
                type="file"
                accept="image/*"
                capture="user"
                className="gs-hidden-input"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  closeCameraModal();
                  const reader = new FileReader();
                  reader.onload = () => setRawPhotoSrc(String(reader.result || ''));
                  reader.readAsDataURL(file);
                }}
              />
            </div>

            <div className="gs-photo-crop-area">
              <canvas
                ref={cropCanvasRef}
                width={180}
                height={210}
                className="gs-photo-crop-canvas"
                style={{ display: rawPhotoSrc ? 'block' : 'none' }}
              />
              {!rawPhotoSrc && photoDataUrl && (
                <img src={photoDataUrl} alt="Cropped passport preview" className="gs-photo-crop-canvas" />
              )}
              {(rawPhotoSrc || photoDataUrl) && (
                <div className="gs-crop-sliders">
                  <label>
                    <Crop size={13} /> Zoom ({cropZoom.toFixed(1)}x)
                    <input type="range" min="1" max="2.2" step="0.1" value={cropZoom} onChange={e => setCropZoom(Number(e.target.value))} />
                  </label>
                  <label>
                    Horizontal ({cropOffsetX}px)
                    <input type="range" min="-60" max="60" step="2" value={cropOffsetX} onChange={e => setCropOffsetX(Number(e.target.value))} />
                  </label>
                  <label>
                    Vertical ({cropOffsetY}px)
                    <input type="range" min="-60" max="60" step="2" value={cropOffsetY} onChange={e => setCropOffsetY(Number(e.target.value))} />
                  </label>
                </div>
              )}
            </div>
          </div>
        </div>

        {mismatchReport && (
          <div className={`gs-mismatch-result ${mismatchReport.has_mismatch ? 'warning' : 'ok'}`}>
            <div className="gs-mismatch-head">
              {mismatchReport.has_mismatch ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}
              <strong>
                {mismatchReport.has_mismatch ? t(lang, 'mismatchWarning') : t(lang, 'mismatchClean')}
              </strong>
            </div>
            {mismatchReport.mismatches?.length > 0 && (
              <div className="gs-mismatch-choices">
                {mismatchReport.mismatches.map((m, idx) => (
                  <div key={idx} className="gs-mismatch-choice-row">
                    <div>
                      <strong>{m.field.replace(/_/g, ' ')}:</strong> {m.docA.toUpperCase()} has “{m.valueA}” vs {m.docB.toUpperCase()} has “{m.valueB}”
                    </div>
                    <div className="gs-mismatch-choice-btns">
                      <button
                        type="button"
                        className="gs-btn-amber-soft"
                        onClick={() => handleChooseMismatchOption(m, m.valueA, m.docA)}
                      >
                        Use “{m.valueA}” ({m.docA})
                      </button>
                      <button
                        type="button"
                        className="gs-btn-amber-soft"
                        onClick={() => handleChooseMismatchOption(m, m.valueB, m.docB)}
                      >
                        Use “{m.valueB}” ({m.docB})
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {resolvedNote && <div className="gs-banner-success" style={{ marginBottom: 10 }}>{resolvedNote}</div>}

        {!embeddedInForm && (
          <div className="gs-scheme-actions">
            {onBack && (
              <button type="button" className="gs-btn-secondary" onClick={onBack}>
                ← Change Scheme
              </button>
            )}
            <button
              type="button"
              className="gs-btn-secondary"
              onClick={() => (onSkipDocsToVoice ? onSkipDocsToVoice() : onConfirmAndAutoFill?.())}
            >
              <Mic size={16} />
              <span>No Docs — Fill Form by Voice / Keyboard</span>
            </button>
            <button type="button" className="gs-btn-primary" onClick={() => onConfirmAndAutoFill?.()}>
              <ShieldCheck size={18} />
              <span>{confirmBtnLabel || t(lang, 'confirmApplyDocsBtn')}</span>
            </button>
          </div>
        )}
      </section>

      {cameraTargetSlot && (
        <div className="gs-modal-backdrop" role="dialog" aria-modal="true" aria-label="Camera Capture">
          <div className="gs-modal-card">
            <div className="gs-section-title-row">
              <strong>Capture {cameraTargetSlot === 'photo' ? 'Passport Photograph' : cameraTargetSlot.replace(/_/g, ' ').toUpperCase()}</strong>
              <button type="button" className="gs-reset-btn" style={{ color: '#0F172A', borderColor: '#CBD5E1' }} onClick={closeCameraModal}>
                <X size={16} /> Close
              </button>
            </div>
            {cameraError ? (
              <div className="gs-banner-amber">
                {cameraError}
                <div style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="gs-btn-secondary"
                    onClick={() => captureInputRefs.current[cameraTargetSlot]?.click()}
                  >
                    Choose Image / Camera App
                  </button>
                </div>
              </div>
            ) : (
              <>
                <video ref={videoRef} playsInline muted className="gs-camera-video" />
                <div className="gs-scheme-actions" style={{ marginTop: 10 }}>
                  <button type="button" className="gs-btn-secondary" onClick={closeCameraModal}>Cancel</button>
                  <button type="button" className="gs-btn-primary" onClick={snapCameraPhoto}>
                    <Camera size={16} />
                    <span>Snap &amp; Extract</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
