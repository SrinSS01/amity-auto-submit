import { ElementHandle } from "puppeteer-core";

export interface ModuleData {
	name: string;
	url?: string | undefined;
	index: number
}

export interface ItemData {
	name: string;
	element: ElementHandle<Element>; // Handle to the li item
	link?: string; // Optional: URL if it's a link
	type?: string; // Optional: e.g., 'Quiz', 'Page', 'Feedback' (can infer from link/icon)
}

export interface CourseData {
	index: number;
	name: string;
	url: string | undefined;
}
