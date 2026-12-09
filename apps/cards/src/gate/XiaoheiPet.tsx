import {useEffect, useRef, useState} from 'react';
import idle from './xiaohei-pet/idle.webp';
import surprised from './xiaohei-pet/surprised.webp';
import still from './xiaohei-pet/still.webp';
import './xiaohei-pet.css';

const motionQuery = '(prefers-reduced-motion: reduce)';

export function XiaoheiPet() {
  const [collapsed, setCollapsed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [reacting, setReacting] = useState(false);
  const [broken, setBroken] = useState(false);
  const [reduced, setReduced] = useState(() => window.matchMedia(motionQuery).matches);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const query = window.matchMedia(motionQuery);
    const change = () => setReduced(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function stop() {
    window.clearTimeout(timer.current);
    setReacting(false);
  }
  function greet() {
    if (reacting) return;
    setReacting(true);
    timer.current = window.setTimeout(() => setReacting(false), 2150);
  }
  const animated = !paused && !reduced && !broken;
  return (
    <aside className="xiaohei-pet" aria-label="小黑桌宠">
      {collapsed ? (
        <button type="button" className="xiaohei-pet__toggle" onClick={() => setCollapsed(false)}>叫出小黑</button>
      ) : (
        <>
          {animated ? (
            <button type="button" className="xiaohei-pet__play" aria-label="和小黑打招呼" onClick={greet}>
              <img src={reacting ? surprised : idle} width={128} height={128} alt="" onError={() => setBroken(true)} />
            </button>
          ) : (
            <img className="xiaohei-pet__still" src={still} width={128} height={128} alt="小黑桌宠" />
          )}
          <div className="xiaohei-pet__controls">
            {!reduced && !broken && <button type="button" onClick={() => { stop(); setPaused(value => !value); }}>{paused ? '播放' : '静止'}</button>}
            <button type="button" onClick={() => { stop(); setCollapsed(true); }}>收起</button>
          </div>
        </>
      )}
      <div className="xiaohei-pet__credit">
        <a href="https://xhslink.com/o/2UamnJ5amFu" target="_blank" rel="noopener noreferrer">桌宠：奕潞</a>
        <a href="https://xhslink.com/o/8jb2HpZ9Ddd" target="_blank" rel="noopener noreferrer">原演示</a>
      </div>
    </aside>
  );
}
