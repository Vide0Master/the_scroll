/**
 * Fixed topics an interest can be called after. `text` is what the on-device model reads to get
 * the topic's direction; the name shown to the person is `interests.topics.<id>` in the language
 * files. Several short phrases per topic keep its direction from leaning on one word.
 */
export const TOPICS = [
	{ id: 'cars', text: 'cars, driving, engines, electric vehicles, road trips, repairs' },
	{ id: 'cooking', text: 'cooking, recipes, baking, dinner, restaurants, kitchen' },
	{ id: 'fitness', text: 'fitness, gym, running, workout, training, muscles, sport' },
	{ id: 'music', text: 'music, songs, albums, concerts, guitar, bands, playlists' },
	{ id: 'pets', text: 'pets, cats, dogs, puppies, animals at home, vet' },
	{ id: 'travel', text: 'travel, trips, tourism, flights, cities, hotels, mountains, beach' },
	{ id: 'gaming', text: 'video games, gaming, consoles, players, levels, streams' },
	{ id: 'movies', text: 'movies, films, series, actors, cinema, directors, streaming shows' },
	{ id: 'gardening', text: 'gardening, plants, flowers, vegetables, soil, greenhouse' },
	{
		id: 'programming',
		text: 'programming, software development, code, bugs, servers, frameworks',
	},
	{ id: 'photography', text: 'photography, camera, lenses, photos, portraits, editing' },
	{ id: 'books', text: 'books, reading, novels, authors, literature, library' },
	{ id: 'fashion', text: 'fashion, clothes, style, shoes, outfits, brands' },
	{ id: 'politics', text: 'politics, elections, government, parties, laws, debates' },
	{ id: 'football', text: 'football, soccer, matches, goals, league, players, team' },
	{ id: 'science', text: 'science, research, physics, biology, experiments, discoveries' },
	{ id: 'space', text: 'space, astronomy, planets, rockets, stars, telescope' },
	{ id: 'history', text: 'history, ancient times, wars, museums, archaeology, historians' },
	{ id: 'art', text: 'art, painting, drawing, illustration, galleries, design' },
	{ id: 'health', text: 'health, medicine, doctors, sleep, nutrition, mental wellbeing' },
	{ id: 'finance', text: 'money, finance, investing, stocks, savings, banks, economy' },
	{ id: 'business', text: 'business, startups, entrepreneurs, marketing, careers, work' },
	{ id: 'education', text: 'education, school, university, students, learning, exams' },
	{ id: 'humor', text: 'jokes, memes, funny stories, humor, comedy' },
	{ id: 'nature', text: 'nature, forests, rivers, weather, hiking, wildlife' },
	{
		id: 'architecture',
		text: 'architecture, buildings, interiors, urban planning, home renovation',
	},
	{ id: 'family', text: 'family, parenting, children, relationships, weddings, friends' },
	{ id: 'languages', text: 'languages, learning English, translation, grammar, words' },
	{ id: 'anime', text: 'anime, manga, cartoons, comics, fandom, cosplay' },
	{ id: 'news', text: 'news, breaking events, the world, reports, incidents' },
] as const;

export type TopicID = (typeof TOPICS)[number]['id'];
