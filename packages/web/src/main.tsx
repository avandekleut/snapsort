import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { noteMerge } from './lib/me';
import { refreshAll } from './lib/lists';
import { queryClient } from './lib/query';
import { saveOnLeave } from './lib/ranking-sync';
import { closeToast } from './lib/toast';
import { clearOldBrowserStorage, flushUndo } from './lib/undo-store';
import { router } from './router';
import './index.css';

// Back from the emailed link's button: say what came over from this device.
{
  const params = new URLSearchParams(location.search);
  if (params.get('signed_in')) {
    noteMerge({
      lists: Number(params.get('merged')) || 0,
      left: Number(params.get('left')) || 0,
    });
    history.replaceState(null, '', location.pathname + location.hash);
  }
}

// Lists used to live in this browser; they live on the server now.
clearOldBrowserStorage();

// When the page goes away: finish what a toast was waiting to do (a delete),
// send unsaved answers, and write undo history.
addEventListener('pagehide', () => {
  closeToast();
  saveOnLeave();
  flushUndo();
});
// Phones hide the page without always firing pagehide.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    saveOnLeave();
    flushUndo();
  } else {
    // Back from another tab or app: pick up changes made elsewhere.
    refreshAll();
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <RouterProvider router={router} />
      </MotionConfig>
    </QueryClientProvider>
  </StrictMode>,
);
