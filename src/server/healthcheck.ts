// Probe the local process while using the host expected behind the HTTPS proxy.
// This requires neither public DNS/TLS access nor an archive session/password.
try {
  const port = process.env.PORT || '3005';
  const publicUrl = new URL(
    process.env.PUBLIC_URL || `http://127.0.0.1:${port}`,
  );
  const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
    headers: { Host: publicUrl.host },
    signal: AbortSignal.timeout(4000),
    redirect: 'error',
  });
  if (!response.ok || (await response.json()).ok !== true) {
    throw new Error('Unhealthy response');
  }
} catch {
  console.error('Spoty Stats health check failed.');
  process.exitCode = 1;
}
