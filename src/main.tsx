import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { CustomerDisplay } from './components/CustomerDisplay';
import './index.css';
import {
  installPwaTerminalFetchInterceptor,
  registerPwaServiceWorker,
} from './utils/pwaClient';

installPwaTerminalFetchInterceptor();
registerPwaServiceWorker();

const root = createRoot(document.getElementById('root')!);
const isCustomerDisplay = new URLSearchParams(window.location.search).get('customerDisplay') === '1';

root.render(isCustomerDisplay ? <CustomerDisplay /> : <App />);
