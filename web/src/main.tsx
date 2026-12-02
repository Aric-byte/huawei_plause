import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import './styles.css';

const container = document.getElementById('app');
if (!container) {
    throw new Error('缺少 #app 挂载点');
}

createRoot(container).render(
    <StrictMode>
        <App />
    </StrictMode>,
);