import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { ToastProvider } from './lib/hooks.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(<BrowserRouter><ToastProvider><App /></ToastProvider></BrowserRouter>);
