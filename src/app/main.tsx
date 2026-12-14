import { render } from 'preact';
import { App } from './App';
import '../styles/tokens.css';
import './app.css';
import { registerServiceWorker } from '../site/sw-register';

const root = document.getElementById('app')!;
root.textContent = '';
render(<App />, root);
registerServiceWorker();
