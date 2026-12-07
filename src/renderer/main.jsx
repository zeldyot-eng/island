import { createRoot } from 'react-dom/client';
import { App } from './App';
import { DropletApp } from './droplet/DropletApp';
import { TaskViewApp } from './taskview/TaskViewApp';
import './styles.css';

/* То же окно index.html, но с query-параметром рендерит только нужную
 * часть оболочки: капельку (?droplet=1) или представление задач
 * (?taskview=1). Своей панели задач больше нет — используется системная. */
const params = new URLSearchParams(window.location.search);
const isDroplet = params.get('droplet') === '1';
const isTaskView = params.get('taskview') === '1';

createRoot(document.getElementById('root')).render(
  isTaskView ? <TaskViewApp /> : isDroplet ? <DropletApp /> : <App />
);
