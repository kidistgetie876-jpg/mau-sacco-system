import { useCallback, useEffect, useState } from 'react';
import { Check, Eye, EyeOff, Mail, RefreshCw, Trash2 } from 'lucide-react';
import api from '../../api/client';
import { useLanguage } from '../../i18n/useLanguage';
import { formatEthiopianTimestamp } from '../../utils/ethiopianAccounting';

export default function ContactMessagesPage({ onNotify }) {
  const { t } = useLanguage();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState(null);
  const [replySavingId, setReplySavingId] = useState(null);
  const [replyComposer, setReplyComposer] = useState(null);
  const [replyFeedback, setReplyFeedback] = useState(null);
  const [showHidden, setShowHidden] = useState(true);
  const [deletingId, setDeletingId] = useState(null);
  const [loadError, setLoadError] = useState('');

  const loadMessages = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const response = await api.get('/contact', {
        params: { includeHidden: showHidden ? 'true' : undefined },
      });
      const loadedMessages = Array.isArray(response.data?.messages) ? response.data.messages : [];
      setMessages(loadedMessages);
    } catch (error) {
      const message = error.response?.data?.error || t('Unable to load contact messages.');
      setLoadError(message);
      onNotify('error', message);
    } finally {
      setLoading(false);
    }
  }, [onNotify, showHidden, t]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  const updateStatus = async (id, status) => {
    setUpdatingId(id);
    try {
      const response = await api.patch(`/contact-messages/${id}/status`, { status });
      setMessages((current) => current.map((item) => (
        item.id === id ? response.data.message : item
      )));
      onNotify('success', status === 'resolved'
        ? t('Contact message marked resolved.')
        : t('Contact message marked as read.'));
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Unable to update contact message.'));
    } finally {
      setUpdatingId(null);
    }
  };

  const toggleHidden = async (message) => {
    setUpdatingId(message.id);
    try {
      const response = await api.patch(`/contact/${message.id}/hide`);
      const updatedMessage = response.data.message;
      setMessages((current) => current.map((item) => (
        item.id === message.id ? updatedMessage : item
      )));
      if (updatedMessage.is_hidden && !showHidden) setShowHidden(true);
      onNotify(
        'success',
        updatedMessage.is_hidden
          ? t('Sent reply hidden.')
          : t('Sent reply shown.')
      );
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Unable to update contact message visibility.'));
    } finally {
      setUpdatingId(null);
    }
  };

  const deleteMessage = async (message) => {
    const confirmed = window.confirm(t('Permanently delete this contact message? This action cannot be undone.'));
    if (!confirmed) return;

    setDeletingId(message.id);
    try {
      await api.delete(`/contact/${message.id}`);
      setMessages((current) => current.filter((item) => item.id !== message.id));
      if (replyComposer?.id === message.id) setReplyComposer(null);
      if (replyFeedback?.id === message.id) setReplyFeedback(null);
      onNotify('success', t('Contact message permanently deleted.'));
    } catch (error) {
      onNotify('error', error.response?.data?.error || t('Unable to delete contact message.'));
    } finally {
      setDeletingId(null);
    }
  };

  const startReply = (message) => {
    const body = message.reply_message || [
      t('Dear {{name}},', { name: message.name }),
      '',
      t('Thank you for contacting MAU SACCO. We have received your message about "{{subject}}".', {
        subject: message.subject,
      }),
      '',
      t('We will review your inquiry and follow up as soon as possible.'),
      '',
      t('Regards,'),
      'MAU SACCO',
    ].join('\n');
    setReplyComposer({
      id: message.id,
      to: message.email,
      subject: `Re: ${message.subject}`,
      body,
    });
    setReplyFeedback(null);
  };

  const sendReply = async (event, messageId) => {
    event.preventDefault();
    const reply = replyComposer?.body.trim();
    if (!reply || reply.length > 5000) {
      onNotify('error', t('Reply must be between 1 and 5000 characters.'));
      return;
    }

    setReplySavingId(messageId);
    setReplyFeedback(null);
    try {
      const response = await api.post(`/contact/${messageId}/reply`, {
        reply_message: reply,
      });
      setMessages((current) => current.map((item) => (
        item.id === messageId ? response.data.message : item
      )));
      setReplyComposer(null);
      setReplyFeedback({ id: messageId, type: 'success', message: t('Email reply sent successfully.') });
      onNotify('success', t('Email reply sent successfully.'));
    } catch (error) {
      const responseData = error.response?.data;
      const feedbackMessage = responseData?.code === 'SMTP_NOT_CONFIGURED'
        ? t('SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM as shown in .env.example, or use the email draft fallback below.')
        : responseData?.code === 'SMTP_SEND_FAILED'
          ? t('Email could not be sent. Use the email draft fallback below.')
          : responseData?.code === 'EMAIL_SENT_TRACKING_FAILED'
            ? t('Email was sent, but reply tracking failed. Do not retry until an administrator checks the message.')
            : responseData?.error === 'Reply must be between 1 and 5000 characters.'
              ? t('Reply must be between 1 and 5000 characters.')
              : t('Unable to send email reply.');
      setReplyFeedback({
        id: messageId,
        type: 'error',
        message: feedbackMessage,
        fallback: responseData?.fallback || null,
      });
      onNotify('error', feedbackMessage);
      if (responseData?.sent) void loadMessages();
    } finally {
      setReplySavingId(null);
    }
  };

  const statusClass = (status) => {
    if (status === 'unread') return 'bg-amber-100 text-amber-800';
    if (status === 'resolved') return 'bg-emerald-100 text-emerald-800';
    if (status === 'Replied') return 'bg-violet-100 text-violet-800';
    return 'bg-sky-100 text-sky-800';
  };

  return (
    <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Mail size={20} /> {t('Contact Messages')}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {t('Review inquiries submitted through the public contact form.')}
          </p>
        </div>
        <button
          type="button"
          aria-pressed={showHidden}
          title={showHidden ? t('Hide hidden messages') : t('Show hidden messages')}
          onClick={() => setShowHidden((value) => !value)}
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold ${
            showHidden
              ? 'border-sky-700 bg-sky-50 text-sky-800'
              : 'border-slate-300 text-slate-700 hover:bg-slate-50'
          }`}
        >
          {showHidden ? <EyeOff size={16} /> : <Eye size={16} />}
          {showHidden ? t('Hide Hidden') : t('Show Hidden')}
        </button>
        <button
          type="button"
          onClick={() => void loadMessages()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          <RefreshCw size={16} /> {t('Refresh')}
        </button>
      </header>

      {loadError && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">
          {loadError}
        </p>
      )}

      {loading ? (
        <p className="py-8 text-center text-sm text-slate-500">{t('Loading contact messages...')}</p>
      ) : messages.length === 0 ? (
        <p className="rounded-lg bg-slate-50 px-4 py-10 text-center text-sm text-slate-500">
          {showHidden ? t('No contact messages found.') : t('No contact messages have been received.')}
        </p>
      ) : (
        <div className="space-y-4">
          {messages.map((message) => (
            <article
              key={message.id}
              className={`rounded-xl border p-4 sm:p-5 ${
                message.is_hidden ? 'border-slate-300 bg-slate-50/80' : 'border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-bold text-slate-900">{message.subject}</h2>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass(message.status)}`}>
                      {t(message.status === 'unread'
                        ? 'Unread'
                        : message.status === 'resolved'
                          ? 'Resolved'
                          : message.status === 'Replied'
                            ? 'Replied'
                            : 'Read')}
                    </span>
                    {message.is_hidden && (
                      <span className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700">
                        {t('Hidden')}
                      </span>
                    )}
                    {message.reply_drafted_at && (
                      <span className="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-semibold text-violet-800">
                        {t('Reply draft prepared')}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-slate-700">
                    {message.name} · <a className="text-sky-800 underline" href={`mailto:${message.email}`}>{message.email}</a>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {message.created_at && !Number.isNaN(new Date(message.created_at).getTime())
                      ? formatEthiopianTimestamp(message.created_at)
                      : '—'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-label={message.is_hidden ? t('Show sent reply') : t('Hide sent reply')}
                    title={message.is_hidden ? t('Show sent reply') : t('Hide sent reply')}
                    onClick={() => void toggleHidden(message)}
                    disabled={updatingId === message.id || deletingId === message.id || replySavingId === message.id}
                    className="inline-flex items-center justify-center rounded-lg border border-slate-300 p-2 text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {message.is_hidden ? <Eye size={16} /> : <EyeOff size={16} />}
                  </button>
                  <button
                    type="button"
                    aria-label={t('Delete contact message')}
                    title={t('Delete contact message')}
                    onClick={() => void deleteMessage(message)}
                    disabled={deletingId === message.id || updatingId === message.id || replySavingId === message.id}
                    className="inline-flex items-center justify-center rounded-lg border border-red-200 p-2 text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Trash2 size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => startReply(message)}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-950 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-900"
                  >
                    <Mail size={14} /> {t('Reply')}
                  </button>
                  {message.status === 'unread' && (
                    <button
                      type="button"
                      onClick={() => void updateStatus(message.id, 'read')}
                      disabled={updatingId === message.id}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      {t('Mark as read')}
                    </button>
                  )}
                  {message.status !== 'resolved' && (
                    <button
                      type="button"
                      onClick={() => void updateStatus(message.id, 'resolved')}
                      disabled={updatingId === message.id}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                    >
                      <Check size={14} /> {t('Resolve')}
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">
                {message.message}
              </p>
              {message.reply_message && message.replied_at && (
                <section className="mt-4 rounded-lg border border-violet-200 bg-violet-50/60 p-4">
                  <h3 className="font-semibold text-violet-950">{t('Sent reply')}</h3>
                  <p className="mt-1 text-xs text-violet-800">
                    {t('Sent at')}: {formatEthiopianTimestamp(message.replied_at)}
                  </p>
                  <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">
                    {message.is_hidden ? t('Hidden reply') : message.reply_message}
                  </p>
                </section>
              )}
              {replyFeedback?.id === message.id && (
                <div
                  role={replyFeedback.type === 'error' ? 'alert' : 'status'}
                  className={`mt-4 rounded-lg px-4 py-3 text-sm ${
                    replyFeedback.type === 'error'
                      ? 'bg-red-50 text-red-800'
                      : 'bg-emerald-50 text-emerald-800'
                  }`}
                >
                  <p>{replyFeedback.message}</p>
                  {replyFeedback.fallback && (
                    <a
                      className="mt-2 inline-flex font-semibold underline"
                      href={`mailto:${replyFeedback.fallback.to}?subject=${encodeURIComponent(replyFeedback.fallback.subject)}&body=${encodeURIComponent(replyFeedback.fallback.body)}`}
                    >
                      {t('Open email draft fallback')}
                    </a>
                  )}
                </div>
              )}
              {replyComposer?.id === message.id && (
                <form
                  onSubmit={(event) => void sendReply(event, message.id)}
                  className="mt-5 space-y-4 rounded-xl border border-sky-200 bg-sky-50/60 p-4"
                >
                  <h3 className="font-bold text-slate-900">{t('Reply to inquiry')}</h3>
                  <label className="block space-y-1.5">
                    <span className="text-sm font-semibold text-slate-700">{t('Recipient')}</span>
                    <input
                      type="email"
                      value={replyComposer.to}
                      readOnly
                      className="w-full rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-sm text-slate-700"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-sm font-semibold text-slate-700">{t('Subject')}</span>
                    <input
                      type="text"
                      required
                      maxLength={200}
                      value={replyComposer.subject}
                      readOnly
                      className="w-full rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-sm text-slate-700"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-sm font-semibold text-slate-700">{t('Reply message')}</span>
                    <textarea
                      required
                      maxLength={5000}
                      rows={7}
                      value={replyComposer.body}
                      placeholder={t('Write your reply...')}
                      onChange={(event) => setReplyComposer((current) => ({
                        ...current,
                        body: event.target.value,
                      }))}
                      className="w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm leading-6 text-slate-900"
                    />
                  </label>
                  <p className="text-xs leading-5 text-slate-600">
                    {t('The reply will be sent to the sender by the configured email service.')}
                  </p>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setReplyComposer(null)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-white"
                    >
                      {t('Cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={replySavingId === message.id || !replyComposer.body.trim()}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-950 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <Mail size={15} />
                      {replySavingId === message.id
                        ? t('Sending email reply...')
                        : t('Send email reply')}
                    </button>
                  </div>
                </form>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
