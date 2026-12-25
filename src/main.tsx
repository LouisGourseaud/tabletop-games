import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { boot } from './net/session';
import { App } from './ui/App';
import './ui/style.css';

const invite = boot();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App invite={invite} />
  </StrictMode>,
);
