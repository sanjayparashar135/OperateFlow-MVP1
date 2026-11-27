interface PageHeaderProps {
  title: string
  description: string
}

export function PageHeader({ title, description }: PageHeaderProps) {
  return (
    <header className="mb-6 max-w-3xl">
      <h2 className="m-0 text-xl font-semibold tracking-tight text-of-ink sm:text-2xl">
        {title}
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed text-of-ink-muted sm:text-[15px]">
        {description}
      </p>
    </header>
  )
}
