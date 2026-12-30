import { Construction } from 'lucide-react';

interface PlaceholderPageProps {
  title: string;
  phase: string;
  description: string;
  features: string[];
}

export function PlaceholderPage({ title, phase, description, features }: PlaceholderPageProps) {
  return (
    <div className="bustrack-card p-6 lg:p-8 max-w-3xl">
      <div className="flex items-start gap-4">
        <div className="h-11 w-11 rounded-control bg-primary-container text-primary flex items-center justify-center shrink-0">
          <Construction className="h-5 w-5" />
        </div>
        <div>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-accent-container text-amber-800">
            {phase}
          </span>
          <h2 className="mt-2 text-xl font-display font-bold text-ink-primary">{title}</h2>
          <p className="mt-1.5 text-sm text-ink-secondary">{description}</p>
          <ul className="mt-4 space-y-2">
            {features.map((feature) => (
              <li key={feature} className="flex items-center gap-2 text-sm text-ink-primary">
                <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
                {feature}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
