import { Search } from 'lucide-react';
import '../Input/Input.css';
import './SearchBar.css';

/** Search input used in list-screen toolbars. */
export default function SearchBar({ placeholder = 'Search…', className = '', ...rest }) {
  return (
    <div className={`field search-bar ${className}`}>
      <div className="field__control">
        <Search size={16} className="field__icon" />
        <input type="search" className="field__input field__input--icon" placeholder={placeholder} aria-label={placeholder} {...rest} />
      </div>
    </div>
  );
}
