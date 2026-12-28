import { error } from '@sveltejs/kit';
import { guides } from '$lib/guides';
import type { PageLoad } from './$types';

export const prerender = true;
// Generate every tuning directly, independent of links on the home page.
export const entries = () => guides.filter(g => g.slug).map(({ slug }) => ({ slug }));
export const trailingSlash = 'always';

export const load: PageLoad = ({ params }) => {
	const guide = guides.find(g => g.slug === (params.slug ?? ''));
	if (!guide) error(404, 'Unknown tuning');
	return { guide };
};
