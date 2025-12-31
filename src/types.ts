import { ElementHandle } from "puppeteer-core";

export interface ModuleData {
	index: number;
	name: string;
	sectionElement: ElementHandle<Element>; // Handle to the main module section div
}

export interface ItemData {
	name: string;
	element: ElementHandle<Element>; // Handle to the li item
	link?: string; // Optional: URL if it's a link
	type?: string; // Optional: e.g., 'Quiz', 'Page', 'Feedback' (can infer from link/icon)
}

export interface CourseData<T extends Node> {
	index: number;
	name: string;
	buttonElement: ElementHandle<T>;
	url?: string; // Optional: Store the course view URL
}
