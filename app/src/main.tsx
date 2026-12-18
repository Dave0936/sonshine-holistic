import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// The client theme goes first: its font @import must stay at the top of the built CSS.
import '@client/theme.css';
import './styles/fig-tokens.css';
import './styles/colors.css';
import './styles/typography.css';
import './styles/layout.css';
import './styles/app.css';
import App from './App';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
