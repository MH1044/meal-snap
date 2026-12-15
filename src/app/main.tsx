import { render } from 'preact';
import { App } from './App';
import '../styles/tokens.css';
import './app.css';
import { registerServiceWorker } from '../site/sw-register';
import { IS_APP, openLinksOutside } from '../lib/native';

const root = document.getElementById('app')!;
root.textContent = '';
render(<App />, root);
if (IS_APP) openLinksOutside();
else registerServiceWorker();
