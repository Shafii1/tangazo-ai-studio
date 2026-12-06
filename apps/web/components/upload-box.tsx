'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { Button, Spinner } from '@/components/ui';
import { ApiError, uploadFile } from '@/lib/api';

export type UploadValue = { key: string; preview: string; name: string } | null;

export function UploadBox({
  label,
  hint,
  kind,
  accept,
  value,
  onChange,
  preview,
}: {
  label: string;
  hint: string;
  kind: 'avatar' | 'screen';
  accept: string;
  value: UploadValue;
  onChange: (value: UploadValue) => void;
  preview: 'image' | 'video';
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError('');
    setUploading(true);
    try {
      const result = await uploadFile(file, kind);
      onChange({
        key: result.key,
        preview: URL.createObjectURL(file),
        name: file.name,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to upload the file.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div>
      <p className="label">{label}</p>
      <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-4">
        {value ? (
          <div className="flex items-start gap-4">
            <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-ink-900">
              {preview === 'image' ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={value.preview} alt="Preview" className="h-full w-full object-cover" />
              ) : (
                <video src={value.preview} className="h-full w-full object-cover" muted />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-white">{value.name}</p>
              <p className="mt-1 text-xs text-white/35">Uploaded</p>
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => inputRef.current?.click()}>
                  Change
                </Button>
                <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
                  Remove
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex w-full flex-col items-center justify-center gap-2 py-6 text-center"
            disabled={uploading}
          >
            {uploading ? (
              <>
                <Spinner className="h-6 w-6 text-mint-300" />
                <span className="text-sm text-white/60">Uploading...</span>
              </>
            ) : (
              <>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-mint-400/10 text-mint-300">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />
                  </svg>
                </span>
                <span className="text-sm font-medium text-white/70">Click to upload</span>
                <span className="max-w-xs text-xs leading-relaxed text-white/35">{hint}</span>
              </>
            )}
          </button>
        )}
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          className="hidden"
          onChange={(event) => void handleFile(event)}
        />
      </div>
      {error ? <p className="mt-2 text-xs text-red-300">{error}</p> : null}
    </div>
  );
}
