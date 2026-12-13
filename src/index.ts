import { launch, Page } from 'puppeteer-core';
import * as readline from "node:readline";
import { CourseData, ModuleData } from "./types";
import {confirmPrompt, selectBrowser, selectCourseOrModulePrompt} from "./prompts";

const stdio = readline.createInterface( {
	input: process.stdin,
	output: process.stdout
} )

const userEmail = process.env["AMITY_MAIL"];
const userPassword = process.env["AMITY_PASSWORD"];
const modelUrl = process.env["MODEL_URL"];
const courseLink = process.env["COURSE_LINK"];

async function login( page: Page ) {
	if ( !userEmail || !userPassword || !courseLink ) {
		return "Env not set (userEmail | userPassword | courseLink)"
	}
	await page.goto( courseLink, { waitUntil: 'networkidle2' } );
	await page.setViewport( { width: 1920, height: 1080 } );
	const userNameSelector = "input[name=username]";
	const passwordSelector = "input[name=password]";
	const loginSelector = "button ::-p-text(Log in)";
	await page.waitForSelector( userNameSelector, { visible: true, timeout: 10000 } );
	await page.waitForSelector( passwordSelector, { visible: true, timeout: 10000 } );
	await page.waitForSelector( loginSelector, { visible: true, timeout: 10000 } );
	await page.$eval( userNameSelector, el => el.style.outline = '2px solid red' );
	await page.$eval( userNameSelector, el => el.style.outlineOffset = '2px' );
	await page.$eval( passwordSelector, el => el.style.outline = '2px solid red' );
	await page.$eval( passwordSelector, el => el.style.outlineOffset = '2px' );
	await page.type( userNameSelector, userEmail );
	await page.type( passwordSelector, userPassword );
	await Promise.all( [
		// page.click( loginSelector ),
		page.waitForNavigation( { waitUntil: 'networkidle0', timeout: 60000 } )
	] );
}

async function init() {
	const browser = await launch( {
		// executablePath: "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
		// executablePath: "/usr/bin/brave",
		executablePath: await selectBrowser(),
		headless: false,
		defaultViewport: null, // Important: Set to null so Puppeteer doesn't override
		args: [
			'--start-maximized' // This command-line argument tells Chromium to maximize
		]
	} );
	const page = await browser.newPage();
	return { browser, page };
}

async function imageUrlToDataUrl( page: Page, imageUrl: string ): Promise<string> {
	return await page.evaluate( async ( url ) => {
		const response = await fetch( url );

		if ( !response.ok ) {
			throw new Error( `Failed to fetch image: ${ response.status } ${ response.statusText }` );
		}

		const blob = await response.blob();

		return await new Promise<string>( ( resolve, reject ) => {
			const reader = new FileReader();

			reader.onloadend = () => resolve( reader.result as string );
			reader.onerror = () => reject( reader.error );

			reader.readAsDataURL( blob );
		} );
	}, imageUrl );
}

async function listAllModuleContent( page: Page, selectedModuleNumber: number ): Promise<void> {
	const moduleContentSelector = `[data-id] #courseindexcollapse${ selectedModuleNumber } ul li .edw-section-content-wrapper`;
	type ModuleContent = {
		href: string;
		isComplete: boolean
	};

	const moduleContents: ModuleContent[] = await page.$$eval( moduleContentSelector, ( anchors ) => anchors.map( element => {
		const anchorElement = element.querySelector( 'a' );
		const spanElement = element.querySelector( 'span' );
		const href = anchorElement?.getAttribute( 'href' ) || '';
		const dataValue = spanElement?.getAttribute( "data-value" );
		const isComplete = dataValue !== "0";
		console.log( { spanElement, dataValue, isComplete } );
		return { href, isComplete, spanElement };
	} ).filter( ( { href } ) => !!href ) );

	const { pages, quizes } = moduleContents.reduce( ( acc: {
		pages: ModuleContent[],
		quizes: ModuleContent[]
	}, moduleContent ) => {
		if ( moduleContent.href.includes( '/quiz/' ) ) {
			acc.quizes.push( moduleContent );
		} else {
			acc.pages.push( moduleContent );
		}
		return acc;
	}, { pages: [], quizes: [] } );

	console.log( `${ pages.length } pages and ${ quizes.length } quizes are found.` );

	try {
		if ( pages.length > 0 ) {
			const openPages = await confirmPrompt( "Do you want to open module pages?" );

			if ( openPages ) {
				console.log( '\nOpening module pages...' );
				for ( const { href, isComplete } of pages ) {
					if ( !href || isComplete ) {
						continue;
					}
					if ( href.startsWith( "#" ) ) {
						await page.evaluate( href => {
							const el = document.querySelector<HTMLAnchorElement>( `a[href="${ href }"]` );
							if ( el ) {
								el.scrollIntoView( { block: "center" } );
								el.click();
							}
						}, href );
					} else {
						await page.goto( href, { waitUntil: "networkidle0", timeout: 120_000 } );
					}
				}
			}
		}

		if ( quizes.length > 0 ) {
			const openQuizzes = await confirmPrompt( "Do you want to open module quizzes?" );

			if ( openQuizzes ) {
				console.log( '\nOpening module quizzes...' );
				for ( const { href, isComplete } of quizes ) {
					if ( !href || isComplete ) {
						continue;
					}
					// console.log( { href, isComplete } );
					const newPage = await page.browser().newPage();
					await newPage.goto( href, { waitUntil: 'networkidle0' } );
					// const attemptButton = await newPage.$( "button[type='submit']" );
					const attemptButton = await newPage.$( "form[action$=\"/mod/quiz/startattempt.php\"] button[type=\"submit\"]" );
					if ( !attemptButton ) return;
					try {
						await Promise.all( [
							newPage.waitForNavigation(),
							attemptButton.click()
						] );
						console.log( "Clicked on attempt button" )
					} catch ( e ) {
						const startAttempt = await newPage.waitForSelector( "input[value='Start attempt']" )
						if ( startAttempt ) {
							await Promise.all( [
								newPage.waitForNavigation(),
								startAttempt.click()
							] );
							console.log( "Clicked on start attempt button" )
						}
					}

					console.log( "Attempt started" )
					const qDivs = await newPage.$$( "form div[id^='question-']" );
					const questions = await Promise.all( qDivs.map( async q => {
							const answers = await Promise.all( Array.from( await q.$$( ".answer > div" ) ).map( async answer => await answer.$eval( "div[data-region='answer-label']", async el => {
									const img = el.querySelector<HTMLImageElement>( "img" );
									const answerNumber = el.querySelector( ".answernumber" )?.textContent
										?.replace( /\s+/g, " " )
										.trim() ?? "";
									let label: {
										answerNumber: string;
										content?: string;
										isImage: boolean;
									};
									if ( img ) {
										const dataUrl = await imageUrlToDataUrl( newPage, img.src );
										label = { answerNumber, content: dataUrl, isImage: true };
									} else {
										label = {
											answerNumber,
											content: el.querySelector( "div" )?.textContent!.replace( /\s+/g, " " ).trim(),
											isImage: false
										}
									}
									return {
										input: el.id,
										label,
									}
								} )
							) );
							return ({
								qText: (await q.$eval( ".qtext", async el => {
									const image = el.querySelector( "img" );
									if ( image ) {
										const dataUrl = await imageUrlToDataUrl( newPage, image.src );
										return { content: dataUrl, isImage: true };
									}
									return { content: el.textContent!.trim(), isImage: false }
								} )),
								answers: answers.reduce( ( acc, obj ) => {
									const option = obj.label.answerNumber.replace('.', '').toLowerCase();
									acc.set( option, {
										input: obj.input, label: obj.label
									} );
									return acc;
								}, new Map<string, {
									input: string,
									label: { answerNumber: string, content?: string, isImage: boolean }
								}> )
							});
						}
					) );
					const query = questions
						.flatMap( ( {
							            qText,
							            answers
						            }, index ) => {
							const questionBlock = {
								"role": "user",
								"content": [
									{
										"type": "text",
										"text": 'Q' + (index + 1)
									},
									qText.isImage ? {
										"type": "image_url",
										"image_url": {
											url: qText.content
										}
									} : {
										"type": "text",
										"text": qText.content
									}
								]
							};
							const answerBlock = answers.entries().map( ans => {
								const label = ans[1].label;
								return {
									"role": "user",
									"content": [
										{
											"type": "text",
											"text": label.answerNumber
										},
										label.isImage ? {
											"type": "image_url",
											"image_url": {
												url: label.content
											}
										} : {
											"type": "text",
											"text": label.content
										}
									]
								}
							} );
							return [ questionBlock, ...answerBlock ];
						} );

					const myHeaders = new Headers();
					myHeaders.append( "Content-Type", "application/json" );
					myHeaders.append( "Authorization", process.env["MODEL_API_KEY"] ?? "" )
					const requestOptions = {
						method: "POST",
						headers: myHeaders,
						body: JSON.stringify( {
							"messages": [
								{
									"role": "system",
									"content": "You are a helpful assistant for answering multiple choice quiz questions. The question and options will be provided to you in the following format:\n\nQ1 Question text?\nA. Option A\nB. Option B\nC. Option C\nD. Option D\nE. Option E\n\nPlease provide the correct answer in the following format:\nQ1 -> A\nQ2 -> C\n\nOnly provide the answer without any explanation or additional text."
								},
								...query
							],
							"model": process.env["MODEL_NAME"],
							"max_completion_tokens": 8096,
							"reasoning_effort": "high"
						} ),
					};
					if ( !modelUrl ) {
						return;
					}
					const result = await fetch( modelUrl, requestOptions );
					const response = await result.json();
					const answer: string = response.choices[0].message.content;
					// console.log( "Retrieved LLM Response", answer, '\n' )
					const matches = answer.matchAll( /Q(?<q>\d+) +-> +(?<a>[A-Ea-e])/g ).map( it => it.groups );
					for ( const ans of matches ) {
						const { q, a } = ans as { q: string, a: string };
						const radioButtonId = questions[Number( q ) - 1].answers.get( a.toLowerCase() )?.input;
						await newPage.click( `div[id="${ radioButtonId }"]` )
						// console.log( `Clicked Q${ q } -> ${ a }` );
					}
				}
			}
		}
	} catch ( error ) {
		console.error( 'Error opening module contents:', error );
	}
}

async function selectModule( page: Page ) {
	const sectionSelector = '#course-index div.courseindex-section[data-number]';

	const filteredModules = await page.$$eval( sectionSelector, ( sections ) => {
		// This function runs in the browser context
		const modules: ModuleData[] = [];
		// const filterText = '#Module';
		console.log( '\n--- Available Modules ---' );
		for ( let i = 0; i < sections.length; i++ ) {
			const section = sections[i];
			const anchor = section.querySelector( '.courseindex-section-title a.courseindex-link[data-for="section_title"]' );
			if ( !anchor ) continue;

			const title = anchor.textContent?.trim(); // Get the text content and trim whitespace
			if ( !!title /*&& title.startsWith(filterText)*/ ) {
				// Get the module number from the data-number attribute
				const moduleNumber = parseInt( section.getAttribute( 'data-number' ) || '0', 10 );

				modules.push( {
					name: title,
					// href: anchor.getAttribute( 'href' ) || '',
					index: moduleNumber
				} );
				console.log( `${ moduleNumber }. ${ title }` );
			}
		}
		return modules; // Return the array of matching module objects
	} );

	if ( filteredModules.length === 0 ) {
		throw new Error( 'No modules found. Check selectors or login status.' );
	}

	while ( true ) {
		// Find the module with the matching module_number
		const selectedModule = await selectCourseOrModulePrompt( filteredModules );

		if ( !selectedModule ) {
			(await page.$( "li[data-key='mycourses'] > a" ))?.click();

			const courseCardSelector = 'div[data-region="course-content"]';
			await page.waitForSelector( courseCardSelector, { visible: true, timeout: 30000 } );
			return;
		}

		console.log( `\nSelected: ${ selectedModule.name }` );
		console.log( 'Navigating to module page...' );
		await listAllModuleContent( page, selectedModule.index );
	}
}

async function selectCourse( page: Page ) {
	const courseCardSelector = 'div[data-region="course-content"]';
	await page.waitForSelector( courseCardSelector, { visible: true, timeout: 30000 } );
	const courseCardHandles = await page.$$( courseCardSelector );
	if ( !courseCardHandles || courseCardHandles.length === 0 ) {
		throw new Error( 'No course cards found on the page. Check selectors or login status.' );
	}
	const coursesData: CourseData[] = [];
	for ( let i = 0; i < courseCardHandles.length; i++ ) {
		const cardHandle = courseCardHandles[i];
		let courseName: string | undefined = undefined;
		let courseUrl: string | undefined = undefined;
		let viewButtonHandle = null;
		// Find the name element within this specific card
		const nameElement = await cardHandle.$( 'a.aalink.coursename span.multiline' );
		if ( nameElement ) {
			courseName = await nameElement.evaluate( el => el.textContent?.trim() );
		} else {
			// Fallback: Try the title attribute of the link
			const nameLinkElement = await cardHandle.$( 'a.aalink.coursename' );
			if ( nameLinkElement ) {
				courseName = await nameLinkElement.evaluate( el => el.getAttribute( 'title' )?.trim() );
			}
		}

		// Find the 'View Course' button element within this specific card
		viewButtonHandle = await cardHandle.$( 'a.btn.view-course-btn' );
		if ( viewButtonHandle ) {
			courseUrl = await viewButtonHandle.evaluate( el => el.href );
		}
		if ( courseName && viewButtonHandle ) {
			coursesData.push( {
				index: i + 1, // 1-based index for user
				name: courseName,
				url: courseUrl, // Store the ElementHandle
			} );
			// console.log( `${ i + 1 }. ${ courseName }` );
		} else {
			console.warn( `Skipping card ${ i + 1 }: Could not find name or button element.` );
		}
	}
	if ( coursesData.length === 0 ) {
		throw new Error( 'Could not extract data from any course cards.' );
	}

	while ( true ) {
		const selectedCourse = await selectCourseOrModulePrompt( coursesData );
		if ( !selectedCourse ) {
			return;
		}

		// console.log( `\nSelected: ${ selectedCourse.name }` );
		console.log( 'Clicking "View Course" button...' );

		if ( !selectedCourse.url ) {
			throw new Error( `No course URL found for ${ selectedCourse.name }` );
		}

		await page.goto( selectedCourse.url, {
			waitUntil: 'networkidle0',
			timeout: 120_000
		} );
		console.log( `Successfully navigated to course: ${ selectedCourse.name }` );

		await selectModule( page );
	}
}

async function main() {
	const { browser, page } = await init();
	const error = await login( page );
	if ( error ) {
		console.error( error );
		return;
	}

	try {
		await selectCourse( page );
	} catch ( error ) {
		console.error( error );
		return;
	} finally {
		await browser.close();
		stdio.close();
	}
}

main().catch( console.error );
