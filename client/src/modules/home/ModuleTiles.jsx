import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { modulesForRole } from '../../config/modules';
import { useAuth } from '../../context/AuthContext';
import './Dashboard.css';

/** Module-wise map of every screen the current role can open (generated from config/modules.js). */
export default function ModuleTiles() {
  const { role } = useAuth();
  const sections = modulesForRole(role).filter((m) => m.key !== 'home' && m.key !== 'settings-hub');

  return (
    <div className="grid grid--cards">
      {sections.map((section) => (
        <div key={section.key} className="module-tile">
          <p className="module-tile__label">{section.label}</p>
          <ul className="module-tile__list">
            {section.items.map((item) => (
              <li key={item.key}>
                <Link to={item.path} className="module-tile__link">
                  <span className="module-tile__icon"><item.icon size={16} /></span>
                  <span className="module-tile__text">
                    <strong>{item.label}</strong>
                    <span>{item.description}</span>
                  </span>
                  <ArrowRight size={16} className="module-tile__arrow" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
