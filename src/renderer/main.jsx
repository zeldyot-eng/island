import { createRoot } from 'react-dom/client';
import { App } from './App';
import { DropletApp } from './droplet/DropletApp';
import { TaskViewApp } from './taskview/TaskViewApp';
import { useTheme } from './theme';
import './styles.css';

/* То же окно index.html, но с query-параметром рендерит только нужную
 * часть оболочки: капельку (?droplet=1) или представление задач
 * (?taskview=1). Своей панели задач больше нет — используется системная. */
const params = new URLSearchParams(window.location.search);
const isDroplet = params.get('droplet') === '1';
const isTaskView = params.get('taskview') === '1';

/* Система drag&drop: не даём окну «уехать» на перетащенный файл.
 * Свои зоны (например, выбор файла Запрета в настройках) обрабатывают drop
 * сами — здесь гасим только навигацию по умолчанию. */
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => event.preventDefault());

/* Тема применяется сразу во всех окнах (остров, капелька, панель задач,
 * представление задач), потому что любое из них грузит этот же бандл. */
function Shell() {
  useTheme();

  return isTaskView ? <TaskViewApp /> : isDroplet ? <DropletApp /> : <App />;
}

createRoot(document.getElementById('root')).render(<Shell />);
