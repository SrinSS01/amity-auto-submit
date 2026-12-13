import { select, confirm, input } from "@inquirer/prompts";
import { CourseData, ModuleData } from "./types";

export async function selectBrowser() {
	return await input({message: "Select browser:"})
}

export async function selectCourseOrModulePrompt( courses: (CourseData | ModuleData)[] ) {
	return await select<CourseData | ModuleData | null>( {
		message: "Select a course:",
		loop: false,
		choices: [
			...courses.map( ( { name, index, url } ) => ({
				name,
				value: { index, url, name },
			}) ),
			{
				name: "Quit",
				value: null
			}
		],
	} );
}

export async function confirmPrompt( message: string ) {
	return await confirm( {
		message,
		default: true,
	} )
}

// async function main() {
// 	const selectedCourse = await select( {
// 		message: "Select a course",
// 		choices: [
// 			{
// 				name: "Course 1",
// 				value: "course1",
// 			},
// 			{
// 				name: "Course 2",
// 				value: "course2",
// 			},
// 			{
// 				name: "Course 3",
// 				value: "course3",
// 			},
// 			{
// 				name: "Quit",
// 				value: "quit",
// 			}
// 		],
// 	} );
//
// 	const openPages = await confirm( {
// 		message: "Do you want to open module pages?",
// 		default: true,
// 	} );
//
// 	console.log( { selectedCourse, openPages } );
// }
//
// main().catch( console.error )