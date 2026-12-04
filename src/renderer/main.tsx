import { createRoot } from 'react-dom/client';
import './index.css';

function App() {
  return <h1 className="p-4 text-xl font-semibold">ShopDesk</h1>;
}

createRoot(document.getElementById('root')!).render(<App />);
