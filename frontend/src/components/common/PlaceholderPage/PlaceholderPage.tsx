import './Placeholder.css';

interface PlaceholderPageProps {
  title: string;
  description: string;
}

export function PlaceholderPage({ title, description }: PlaceholderPageProps) {
  return (
    <div className="placeholder-page">
      <div className="placeholder-page__inner">
        <h2 className="placeholder-page__title">{title}</h2>
        <p className="placeholder-page__desc">{description}</p>
        <span className="demo-indicator">Coming in next milestone</span>
      </div>
    </div>
  );
}

