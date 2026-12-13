import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { LocalLibrary } from "./LocalLibrary";
import type { LocalApi } from "../desktop/local-contract.mjs";
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('TV mount point missing');
const local = (window as Window & { nexusLocal?: LocalApi }).nexusLocal;
createRoot(root).render(<StrictMode>{local ? <LocalLibrary api={local} /> : <App />}</StrictMode>);
