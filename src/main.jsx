import React from 'react';
import { createRoot } from 'react-dom/client';
import 'react-toastify/dist/ReactToastify.css';
import './styles/tokens.css';
import './styles/global.css';
import './styles/toast.css';
import App from './App.jsx';
import { resetStartupTheme } from './utils/theme.js';

resetStartupTheme();

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
