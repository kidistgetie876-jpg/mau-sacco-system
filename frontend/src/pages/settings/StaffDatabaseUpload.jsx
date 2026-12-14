import { useState } from 'react';
import { Upload } from 'lucide-react';
import api from '../../api/client';

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export default function StaffDatabaseUpload({ onNotify, onUploadComplete }) {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');

  const handleUpload = async (event) => {
    event.preventDefault();
    if (!file) {
      setError('Choose an Excel or CSV file first.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('The staff file must be no larger than 10 MB.');
      return;
    }
    setUploading(true);
    setError('');
    setSummary(null);
    try {
      const formData = new FormData();
      formData.append('file', file, file.name);
      const response = await api.post('/staff/upload', formData);
      setSummary(response.data);
      await onUploadComplete?.();
      onNotify(
        'success',
        `Staff upload complete: ${response.data.inserted} inserted, ${response.data.updated} updated, ${response.data.invalid} invalid row(s).`
      );
    } catch (uploadError) {
      setError(uploadError.response?.data?.error || uploadError.message || 'Staff upload failed.');
      onNotify('error', uploadError.response?.data?.error || uploadError.message || 'Staff upload failed.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div>
      <form onSubmit={handleUpload} className="flex flex-wrap items-end gap-3">
        <label className="min-w-60 flex-1 text-xs font-semibold text-slate-600">
          Staff data file
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={(event) => {
              setFile(event.target.files?.[0] || null);
              setSummary(null);
              setError('');
            }}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </label>
        <button
          type="submit"
          disabled={!file || uploading}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-950 px-4 py-2 text-sm font-bold text-white hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Upload size={15} />
          {uploading ? 'Uploading…' : 'Upload staff records'}
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {summary && (
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <p className="text-sm font-bold text-slate-800">Upload summary</p>
          <p className="mt-1 text-sm text-slate-700">
            {summary.inserted} inserted · {summary.updated} updated · {summary.invalid} invalid · {summary.processed} processed
          </p>
          {summary.errors?.length > 0 && (
            <div className="mt-3 max-h-52 overflow-auto rounded border border-slate-200 bg-white">
              <ul className="divide-y divide-slate-100 text-sm">
                {summary.errors.map((rowError) => {
                  const alreadyExists = rowError.errors.some((message) =>
                    message.toLowerCase().includes('already exists')
                  );
                  return (
                    <li
                      key={`${rowError.row}-${rowError.employee_id}`}
                      className={`px-3 py-2 ${alreadyExists ? 'bg-green-50 text-green-800' : 'text-red-800'}`}
                    >
                      <strong>Row {rowError.row}</strong>
                      {rowError.employee_id && ` (${rowError.employee_id})`}: {rowError.errors.join(' ')}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
