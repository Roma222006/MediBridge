if (process.env.VITE_DEMO_MODE === 'true') {
  console.error('Refusing to build frontend with VITE_DEMO_MODE=true. Demo mode must be configured dynamically at runtime by the backend.');
  process.exit(1);
}
console.log('[check-demo-build] OK: VITE_DEMO_MODE is not enabled at build time.');
