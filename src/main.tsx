import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/app.css';
import { isMac } from './lib/platform';

// Platform class: Windows/Linux get slim themed scrollbars (see reader.css).
document.documentElement.classList.add(isMac ? 'rl-mac' : 'rl-not-mac');

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
