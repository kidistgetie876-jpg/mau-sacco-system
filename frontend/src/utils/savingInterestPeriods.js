const channelName = 'mau-sacco-saving-interest-periods';
const changeEventName = 'saving-interest-periods-changed';

export function notifySavingInterestPeriodsChanged() {
  if (typeof window === 'undefined') return;

  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(channelName);
    channel.postMessage('changed');
    channel.close();
  } else {
    window.dispatchEvent(new Event(changeEventName));
  }
}

export function subscribeToSavingInterestPeriodChanges(onChange) {
  if (typeof window === 'undefined') return () => {};

  window.addEventListener(changeEventName, onChange);
  const channel = typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel(channelName)
    : null;
  if (channel) channel.addEventListener('message', onChange);

  return () => {
    window.removeEventListener(changeEventName, onChange);
    channel?.removeEventListener('message', onChange);
    channel?.close();
  };
}
