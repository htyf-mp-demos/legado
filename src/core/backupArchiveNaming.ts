/** The remote ZIP always uses the device's local calendar day. Only local copies can use a stable name. */
export function backupArchiveFileName(
  onlyLatest: boolean,
  deviceName: string,
  now = Date.now(),
) {
  if (onlyLatest) return 'backup-htyf.zip';
  const date = new Date(now);
  const day = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
  return 'backup' + day + (deviceName.trim() ? '-' + deviceName : '') + '.zip';
}
