import './PageHeader.css';

/** Top of every screen: breadcrumb (module), title, description and right-side actions. */
export default function PageHeader({ module, title, description, actions, badge }) {
  return (
    <header className="page-header">
      <div className="page-header__text">
        {module && <p className="page-header__module">{module}</p>}
        <div className="page-header__title-row">
          <h1 className="page-header__title">{title}</h1>
          {badge}
        </div>
        {description && <p className="page-header__desc">{description}</p>}
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </header>
  );
}
