import { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Hand, MessageSquare, PhoneCall, Settings, X } from 'lucide-react';
import {
  buildSmsHref,
  buildZaloChatUrl,
  resolveSelectedSosOption,
  type SosCallableOption,
} from '../shared/sosContacts';

interface SosCallSelectorModalProps {
  isOpen: boolean;
  options: SosCallableOption[];
  selectedPhone: string;
  onSelectPhone: (phone: string) => void;
  onClose: () => void;
  onOpenEmergencyBrake: () => void;
  onOpenContacts: () => void;
}

const SOS_URGENT_TEXT = 'Bố/Mẹ đang cần gọi gấp trên SafeAI, con/cháu gọi lại hoặc mở xem ngay nhé!';

export function SosCallSelectorModal({
  isOpen,
  options,
  selectedPhone,
  onSelectPhone,
  onClose,
  onOpenEmergencyBrake,
  onOpenContacts,
}: SosCallSelectorModalProps) {
  const [zaloCopied, setZaloCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setZaloCopied(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeOption = resolveSelectedSosOption(options, selectedPhone);

  const handleCopyForZalo = () => {
    setZaloCopied(true);
    try {
      void navigator.clipboard.writeText(SOS_URGENT_TEXT);
    } catch {
      // ignore clipboard errors when blocked
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sos-picker-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
              <PhoneCall className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <h2 id="sos-picker-title" className="text-xl font-bold text-slate-900">
                Chọn số người thân để gọi SOS
              </h2>
              <p className="text-sm text-slate-600">
                Chọn người thân muốn gọi, sau đó bấm nút đỏ bên dưới để gọi thẳng ngay.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại chọn số người thân"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {activeOption ? (
          <div className="mt-5 space-y-4">
            <div>
              <label htmlFor="sos-modal-relative-select" className="block text-sm font-bold text-slate-800">
                Lựa chọn số điện thoại người thân:
              </label>
              <select
                id="sos-modal-relative-select"
                value={activeOption.phone}
                onChange={(e) => onSelectPhone(e.target.value)}
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900"
              >
                {options.map((opt) => (
                  <option key={opt.id} value={opt.phone}>
                    {opt.label} — {opt.phone}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2" role="radiogroup" aria-label="Danh sách số người thân đã lưu">
              {options.map((opt) => {
                const isSelected = opt.phone === activeOption.phone;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => onSelectPhone(opt.phone)}
                    className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl border-2 px-4 py-3 text-left transition-colors ${
                      isSelected
                        ? 'border-red-600 bg-red-50 text-red-950'
                        : 'border-slate-200 bg-slate-50 text-slate-900 hover:border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-base font-bold">{opt.label}</p>
                      <p className="font-mono text-base font-semibold tabular-nums text-slate-700">
                        {opt.phone}
                      </p>
                    </div>
                    {isSelected ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-xs font-bold text-white">
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span>Đang chọn</span>
                      </span>
                    ) : (
                      <span className="shrink-0 text-xs font-semibold text-slate-500">Bấm để chọn</span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2.5 pt-1">
              <a
                href={`tel:${activeOption.phone}`}
                onClick={onClose}
                className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-lg font-bold text-white shadow-xs transition-colors hover:bg-red-700"
              >
                <PhoneCall className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>
                  Gọi ngay: {activeOption.label} ({activeOption.phone})
                </span>
              </a>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <a
                  href={buildSmsHref(activeOption.phone, SOS_URGENT_TEXT)}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-900 hover:bg-slate-50"
                >
                  <MessageSquare className="h-4 w-4 text-blue-700" aria-hidden="true" />
                  <span>Nhắn SMS gọi lại</span>
                </a>
                <a
                  href={buildZaloChatUrl(activeOption.phone)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleCopyForZalo}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-bold text-white hover:bg-blue-800"
                >
                  <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Copy &amp; Mở Zalo</span>
                </a>
              </div>
              {zaloCopied && (
                <p className="text-xs font-semibold text-emerald-700" role="status">
                  Đã sao chép lời nhắn — chỉ cần dán vào khung chat Zalo của {activeOption.label}.
                </p>
              )}
              <a
                href="tel:113"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-bold text-red-800 hover:bg-red-100"
              >
                <PhoneCall className="h-4 w-4 text-red-700" aria-hidden="true" />
                <span>Gọi Công an 113</span>
              </a>
            </div>
          </div>
        ) : (
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-base font-semibold text-slate-800">
              Ông/Bà chưa lưu số người thân nào. Hãy lưu số con cháu hoặc gọi Công an 113 khi khẩn cấp.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                href="tel:113"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-red-700 px-4 text-base font-bold text-white hover:bg-red-800"
              >
                <PhoneCall className="h-4 w-4" aria-hidden="true" />
                <span>Gọi Công an 113</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenContacts();
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-900 hover:bg-slate-100"
              >
                <Settings className="h-4 w-4 text-blue-700" aria-hidden="true" />
                <span>Lưu số người thân (SOS)</span>
              </button>
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenEmergencyBrake();
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Hand className="h-4 w-4 text-red-600" aria-hidden="true" />
            <span>Mở bảng hướng dẫn bình tĩnh</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenContacts();
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-blue-700 hover:bg-blue-50"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            <span>Quản lý số SOS</span>
          </button>
        </div>
      </div>
    </div>
  );
}
