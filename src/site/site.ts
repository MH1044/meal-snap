import '../styles/tokens.css';
import './site.css';
import { registerServiceWorker } from './sw-register';
import { IS_APP, openLinksOutside } from '../lib/native';

if (IS_APP) openLinksOutside();
else registerServiceWorker();
