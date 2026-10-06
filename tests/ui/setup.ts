import { configure } from '@testing-library/react';

// Lazy section chunks load slowly when every UI file runs in parallel.
configure({ asyncUtilTimeout: 5000 });
