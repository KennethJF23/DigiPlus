import { useEffect, useState } from 'react'

export function navigate(to) {
  history.pushState({}, '', to)
  window.dispatchEvent(new Event('navchange'))
  const hash = to.includes('#') ? to.slice(to.indexOf('#')) : ''
  if (hash) requestAnimationFrame(() => document.querySelector(hash)?.scrollIntoView())
  else window.scrollTo(0, 0)
}

export function usePath() {
  const [path, setPath] = useState(location.pathname)
  useEffect(() => {
    const f = () => setPath(location.pathname)
    window.addEventListener('popstate', f)
    window.addEventListener('navchange', f)
    return () => {
      window.removeEventListener('popstate', f)
      window.removeEventListener('navchange', f)
    }
  }, [])
  return path
}

/** Turns clicks on same-origin <a href="/..."> into client-side navigation. */
export function useLinkInterceptor() {
  useEffect(() => {
    const on = (e) => {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = e.target.closest?.('a')
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return
      const u = new URL(a.href, location.href)
      if (u.origin !== location.origin || u.pathname === location.pathname) return // same page: native anchor
      e.preventDefault()
      navigate(u.pathname + u.search + u.hash)
    }
    document.addEventListener('click', on)
    return () => document.removeEventListener('click', on)
  }, [])
}