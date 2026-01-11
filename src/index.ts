import { ElementHandle, launch, Page, TimeoutError } from 'puppeteer-core';
import * as readline from "node:readline";
import { CourseData } from "./types";

const stdio = readline.createInterface({
	input: process.stdin,
	output: process.stdout
})

const userEmail = "srinjoysinha@amityonline.com";
const userPassword = "AU05212001";

const courseLink = "https://amigo.amityonline.com/my/courses.php";

async function login(page: Page) {
	await page.goto(courseLink, { waitUntil: 'networkidle2' });
	await page.setViewport({ width: 1920, height: 1080 });
	const userNameSelector = "input[name=username]";
	const passwordSelector = "input[name=password]";
	const loginSelector = "button ::-p-text(Log in)";
	await page.waitForSelector(userNameSelector, { visible: true, timeout: 10000 });
	await page.waitForSelector(passwordSelector, { visible: true, timeout: 10000 });
	await page.waitForSelector(loginSelector, { visible: true, timeout: 10000 });
	await page.$eval(userNameSelector, el => el.style.outline = '2px solid red');
	await page.$eval(userNameSelector, el => el.style.outlineOffset = '2px');
	await page.$eval(passwordSelector, el => el.style.outline = '2px solid red');
	await page.$eval(passwordSelector, el => el.style.outlineOffset = '2px');
	await page.type(userNameSelector, userEmail);
	await page.type(passwordSelector, userPassword);
	await Promise.all([
		page.click(loginSelector),
		page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 60000 })
	]);
}

async function init() {
	const browser = await launch({
		// executablePath: "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
		executablePath: "/usr/bin/brave",
		headless: false,
		defaultViewport: null, // Important: Set to null so Puppeteer doesn't override
		args: [
			'--start-maximized' // This command-line argument tells Chromium to maximize
		]
	});
	const page = await browser.newPage();
	return { browser, page };
}

async function listAllModuleContent(page: Page, selectedModuleNumber: number): Promise<void> {
	const moduleContentSelector = `[data-id] #courseindexcollapse${ selectedModuleNumber } ul li .edw-section-content-wrapper`;
	type ModuleContent = {
		href: string;
		isComplete: boolean
	};

	const moduleContents: ModuleContent[] = await page.$$eval(moduleContentSelector, (anchors) => anchors.map(element => {
		const anchorElement = element.querySelector('a');
		const spanElement = element.querySelector('span');
		const href = anchorElement?.getAttribute('href') || '';
		const dataValue = spanElement?.getAttribute("data-value");
		const isComplete = dataValue === "1";
		console.log({ spanElement, dataValue, isComplete });
		return { href, isComplete, spanElement };
	}).filter(({ href }) => !!href));

	const { pages, quizes } = moduleContents.reduce((acc: {
		pages: ModuleContent[],
		quizes: ModuleContent[]
	}, moduleContent) => {
		if ( moduleContent.href.includes('/quiz/') ) {
			acc.quizes.push(moduleContent);
		} else {
			acc.pages.push(moduleContent);
		}
		return acc;
	}, { pages: [], quizes: [] });

	console.log(`${pages.length} pages and ${quizes.length} quizes are found.`);

	try {
		if (pages.length > 0) {
			const openPages = await new Promise<boolean>(resolve => stdio.question('Do you want to open module pages? (y/n)', answer => resolve(answer.toLowerCase() === 'y')));

			if ( openPages ) {
				console.log('\nOpening module pages...');
				for ( const { href, isComplete } of pages ) {
					if ( !href || isComplete ) {
						continue;
					}
					if (href.startsWith("#")) {
						await page.evaluate(href => {
							const el = document.querySelector<HTMLAnchorElement>(`a[href="${href}"]`);
							if (el) {
								el.scrollIntoView({ block: "center" });
								el.click();
							}
						}, href);
					} else {
						await page.goto(href, { waitUntil: "networkidle0" });
					}
				}
			}
		}

		if (quizes.length > 0) {
			const openQuizzes = await new Promise<boolean>(resolve => stdio.question('Do you want to open module quizzes? (y/n)', answer => resolve(answer.toLowerCase() === 'y')));

			if ( openQuizzes ) {
				console.log('\nOpening module quizzes...');
				for ( const { href, isComplete } of quizes ) {
					if ( !href || isComplete ) {
						continue;
					}
					console.log({ href, isComplete });
					const newPage = await page.browser().newPage();
					await newPage.goto(href, { waitUntil: 'networkidle0' });
					const attemptButton = await newPage.$("button[type='submit']");
					if (!attemptButton) return;
					try {
						await Promise.all([
							newPage.waitForNavigation(),
							attemptButton.click()
						]);
						console.log("Clicked on attempt button")
					} catch ( e ) {
						const startAttempt = await newPage.waitForSelector("input[value='Start attempt']")
						if ( startAttempt ) {
							await Promise.all([
								newPage.waitForNavigation(),
								startAttempt.click()
							]);
							console.log("Clicked on start attempt button")
						}
					}

					console.log("Attempt started")
					const qDivs = await newPage.$$("form div[id^='question-']");
					const questions = await Promise.all(qDivs.map(async q => {
							const answers = await Promise.all(Array.from(await q.$$(".answer > div")).map(async answer => await answer.$eval("div[data-region='answer-label']", el => ({
									input: el.id,
									label: el.textContent!.replace(/\s+/g, " ").trim(),
								}))
							));
							return ( {
								qText: ( await q.$eval(".qtext", el => el.textContent!.trim()) ),
								answers: answers.reduce((acc, obj) => {
									const option = obj.label.split(". ")[0];
									acc.set(option, {
										input: obj.input, label: obj.label
									});
									return acc;
								}, new Map<string, { input: string, label: string }>)
							} );
						}
					));
					const query = questions.map(({qText, answers}, index) => 'Q' + (index + 1) + ' ' + qText + '\n' + answers.entries().map(ans => ans[1].label).reduce((acc, obj) => acc.concat(obj).concat('\n'), "")).join("\n");
					const myHeaders = new Headers();
					myHeaders.append("Content-Type", "application/json");
					const requestOptions = {
						method: "POST",
						headers: myHeaders,
						body: JSON.stringify({
							message: query,
						}),
					};
					const result = await fetch("https://l83cdtk7-8080.inc1.devtunnels.ms/query", requestOptions);
					const { answer }: { answer: string } = await result.json();
					const matches = answer.matchAll(/Q(?<q>\d+) +-> +(?<a>[A-Ea-e])/g).map(it => it.groups);
					for ( const ans of matches ) {
						const { q, a } = ans as { q: string, a: string };
						const radioButtonId = questions[Number(q) - 1].answers.get(a)?.input;
						await newPage.click(`div[id="${radioButtonId}"]`)
						console.log(`Clicked Q${q} -> ${a}`);
					}
				}
			}
		}
	} catch ( error ) {
		console.error('Error opening module contents:', error);
	}
}

async function selectModule(page: Page) {
	const sectionSelector = '#course-index div.courseindex-section[data-number]';

	const filteredModules = await page.$$eval(sectionSelector, (sections) => {
		// This function runs in the browser context
		const modules: { title: string; href: string; module_number: number }[] = [];
		const filterText = '#Module';
		console.log('\n--- Available Modules ---');
		for (let i = 0; i < sections.length; i++) {
			const section = sections[i];
			const anchor = section.querySelector('.courseindex-section-title a.courseindex-link[data-for="section_title"]');
			if (!anchor) continue;

			const title = anchor.textContent?.trim(); // Get the text content and trim whitespace
			if (!!title /*&& title.startsWith(filterText)*/) {
				// Get the module number from the data-number attribute
				const moduleNumber = parseInt(section.getAttribute('data-number') || '0', 10);

				modules.push({
					title: title,
					href: anchor.getAttribute('href') || '',
					module_number: moduleNumber
				});
				console.log(`${moduleNumber}. ${title}`);
			}
		}
		return modules; // Return the array of matching module objects
	});

	if ( filteredModules.length === 0 ) {
		throw new Error('No modules found. Check selectors or login status.');
	}

	for ( let i = 0; i < filteredModules.length; i++ ) {
		const { title, module_number } = filteredModules[i];
		console.log(`${ module_number }. ${ title }`);
	}

	while ( true ) {
		const input = await new Promise<string>((resolve, reject) => stdio.question("Enter the number of the module you want to view or q to quit: ", input => resolve(input)))
		if ( input.match(/[qQ]/) ) {
			return;
		}
		const moduleNumber = parseInt(input, 10);
		if (isNaN(moduleNumber)) {
			throw new Error('Invalid input. Please enter a valid module number.');
		}

		// Find the module with the matching module_number
		const selectedModule = filteredModules.find(module => module.module_number === moduleNumber);

		if (!selectedModule) {
			throw new Error(`Module number ${moduleNumber} not found. Please enter a number from the list.`);
		}

		console.log(`\nSelected: ${selectedModule.title}`);
		console.log('Navigating to module page...');
		await listAllModuleContent(page, selectedModule.module_number);
	}
}

async function selectCourse(page: Page) {
	const courseCardSelector = 'div[data-region="course-content"]';
	await page.waitForSelector(courseCardSelector, { visible: true, timeout: 30000 });
	const courseCardHandles = await page.$$(courseCardSelector);
	if ( !courseCardHandles || courseCardHandles.length === 0 ) {
		throw new Error('No course cards found on the page. Check selectors or login status.');
	}
	const coursesData: CourseData<HTMLAnchorElement>[] = [];
	console.log('\n--- Available Courses ---');
	for ( let i = 0; i < courseCardHandles.length; i++ ) {
		const cardHandle = courseCardHandles[i];
		let courseName: string | undefined = undefined;
		let viewButtonHandle = null;
		// Find the name element within this specific card
		const nameElement = await cardHandle.$('a.aalink.coursename span.multiline');
		if ( nameElement ) {
			courseName = await nameElement.evaluate(el => el.textContent?.trim());
		} else {
			// Fallback: Try the title attribute of the link
			const nameLinkElement = await cardHandle.$('a.aalink.coursename');
			if ( nameLinkElement ) {
				courseName = await nameLinkElement.evaluate(el => el.getAttribute('title')?.trim());
			}
		}

		// Find the 'View Course' button element within this specific card
		viewButtonHandle = await cardHandle.$('a.btn.view-course-btn');

		if ( courseName && viewButtonHandle ) {
			coursesData.push({
				index: i + 1, // 1-based index for user
				name: courseName,
				buttonElement: viewButtonHandle, // Store the ElementHandle
			});
			console.log(`${ i + 1 }. ${ courseName }`);
		} else {
			console.warn(`Skipping card ${ i + 1 }: Could not find name or button element.`);
		}
	}
	console.log('------------------------\n');
	if ( coursesData.length === 0 ) {
		throw new Error('Could not extract data from any course cards.');
	}

	while ( true ) {
		const input = await new Promise<string>((resolve, reject) => stdio.question(`Enter the number of the course you want to view (1-${ coursesData.length }) or q to quit: `, input => resolve(input)));
		if ( input.match(/[qQ]/) ) {
			return;
		}
		const selectedIndex = parseInt(input, 10) - 1; // Convert to 0-based index

		if ( isNaN(selectedIndex) || selectedIndex < 0 || selectedIndex >= coursesData.length ) {
			throw new Error('Invalid input. Please enter a number from the list.');
		}
		const selectedCourse = coursesData[selectedIndex];
		console.log(`\nSelected: ${ selectedCourse.name }`);
		console.log('Clicking "View Course" button...');

		await Promise.all([
			selectedCourse.buttonElement.click(),
			page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 60000 })
		]);
		console.log(`Successfully navigated to course: ${ selectedCourse.name }`);

		await selectModule(page);
	}
}

async function main() {
	const { browser, page } = await init();
	await login(page);

	try {
		await selectCourse(page);
	} catch ( error ) {
		console.error(error);
		return;
	} finally {
		await browser.close();
		stdio.close();
	}
}

main().catch(console.error);
