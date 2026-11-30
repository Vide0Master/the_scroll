// Sentence parts for synthetic posts. A post is one statement, one detail and one reaction of a
// topic in one language, so a topic yields 4 x 4 x 4 = 64 different texts per language; each text
// embeds to its own vector. Topic keys follow the taxonomy of `ml/eval/topics.tsv`. More topics
// are added by writing one more entry here; nothing else needs to change.

export type Lang = 'en' | 'uk' | 'ru';
export const LANGS: Lang[] = ['en', 'uk', 'ru'];

/** [statements, details, reactions], four of each. */
type Parts = [string[], string[], string[]];

export const TOPICS: Record<string, Record<Lang, Parts>> = {
	cars: {
		en: [
			[
				'Finally picked up the used hatchback I had been watching for weeks.',
				'My old diesel passed inspection, but the mechanic says the brake discs are almost gone.',
				'Took the new electric crossover for a long test drive today.',
				'Changed to winter tyres and the engine oil this weekend.',
			],
			[
				'Fuel consumption on the highway is around six litres per hundred kilometres.',
				'The suspension is soft, but the cabin noise at speed could be better.',
				'Charging at home costs a fraction of what petrol used to.',
				'The gearbox shifts smoothly, though the clutch pedal is a bit heavy.',
			],
			[
				'Best purchase of the year for the daily commute.',
				'Still not sure the extra horsepower was worth the price.',
				'Any tips on keeping a car like this reliable past 200,000 km?',
				'Cannot wait for the first road trip with it.',
			],
		],
		uk: [
			[
				'Нарешті купив вживаний хетчбек, на який дивився кілька тижнів.',
				'Мій старий дизель пройшов техогляд, але механік каже, що гальмівні диски майже стерті.',
				'Сьогодні довго їздив на тест-драйві нового електричного кросовера.',
				'На вихідних поміняв гуму на зимову й замінив моторне мастило.',
			],
			[
				'Витрата пального на трасі близько шести літрів на сотню кілометрів.',
				'Підвіска м’яка, але шум у салоні на швидкості міг би бути меншим.',
				'Зарядка вдома коштує в рази менше, ніж колись бензин.',
				'Коробка перемикається плавно, хоча педаль зчеплення трохи важка.',
			],
			[
				'Найкраща покупка року для щоденних поїздок на роботу.',
				'Не певен, що додаткові кінські сили варті своїх грошей.',
				'Чи є поради, як зберегти таку машину надійною після 200 000 км?',
				'Не можу дочекатися першої довгої подорожі на ній.',
			],
		],
		ru: [
			[
				'Наконец купил подержанный хетчбек, за которым следил несколько недель.',
				'Мой старый дизель прошёл техосмотр, но механик говорит, что тормозные диски почти стёрты.',
				'Сегодня долго катался на тест-драйве нового электрокроссовера.',
				'На выходных поменял резину на зимнюю и заменил моторное масло.',
			],
			[
				'Расход топлива на трассе около шести литров на сотню километров.',
				'Подвеска мягкая, но шум в салоне на скорости мог бы быть меньше.',
				'Зарядка дома стоит в разы дешевле, чем раньше бензин.',
				'Коробка переключается плавно, хотя педаль сцепления тяжеловата.',
			],
			[
				'Лучшая покупка года для ежедневных поездок на работу.',
				'Не уверен, что лишние лошадиные силы стоят своих денег.',
				'Есть советы, как сохранить такую машину надёжной после 200 000 км?',
				'Не могу дождаться первой дальней поездки на ней.',
			],
		],
	},
	cooking: {
		en: [
			[
				'Made a slow-cooked beef stew for the whole family on Sunday.',
				'Tried baking sourdough bread for the first time this week.',
				'Tonight I cooked a creamy mushroom risotto from scratch.',
				'Finally mastered the perfect omelette with a hot non-stick pan.',
			],
			[
				'The secret is to let the onions caramelise for at least twenty minutes.',
				'A spoonful of lemon juice at the end lifts the whole sauce.',
				'The dough needs a long, cold rest in the fridge overnight.',
				'Fresh herbs added at the very last moment make all the difference.',
			],
			[
				'The kitchen smelled amazing for hours afterwards.',
				'Next time I will add a bit more garlic and chili.',
				'Does anyone have a good recipe for a quick weeknight dinner?',
				'Everyone asked for a second plate, which is the best compliment.',
			],
		],
		uk: [
			[
				'У неділю приготував повільно тушкований яловичий гуляш для всієї родини.',
				'Цього тижня вперше спік хліб на заквасці.',
				'Сьогодні ввечері з нуля зварив вершкове різото з грибами.',
				'Нарешті навчився робити ідеальний омлет на гарячій пательні з антипригарним покриттям.',
			],
			[
				'Секрет у тому, щоб цибуля карамелізувалася щонайменше двадцять хвилин.',
				'Ложка лимонного соку наприкінці піднімає смак усього соусу.',
				'Тісту потрібен довгий холодний відпочинок у холодильнику всю ніч.',
				'Свіжа зелень, додана в останню мить, змінює все.',
			],
			[
				'Кухня пахла чудово ще кілька годин.',
				'Наступного разу додам трохи більше часнику й чилі.',
				'Хтось має добрий рецепт швидкої вечері на буденний день?',
				'Всі попросили добавки, а це найкращий комплімент.',
			],
		],
		ru: [
			[
				'В воскресенье приготовил медленно тушёную говядину для всей семьи.',
				'На этой неделе впервые испёк хлеб на закваске.',
				'Сегодня вечером с нуля сварил сливочное ризотто с грибами.',
				'Наконец научился делать идеальный омлет на горячей сковороде с антипригарным покрытием.',
			],
			[
				'Секрет в том, чтобы лук карамелизовался минимум двадцать минут.',
				'Ложка лимонного сока в конце поднимает вкус всего соуса.',
				'Тесту нужен долгий холодный отдых в холодильнике всю ночь.',
				'Свежая зелень, добавленная в последний момент, меняет всё.',
			],
			[
				'Кухня пахла чудесно ещё несколько часов.',
				'В следующий раз добавлю побольше чеснока и чили.',
				'У кого-нибудь есть хороший рецепт быстрого ужина на будний день?',
				'Все попросили добавки, а это лучший комплимент.',
			],
		],
	},
	fitness: {
		en: [
			[
				'Finished my first month of strength training three times a week.',
				'Ran ten kilometres this morning without stopping for the first time.',
				'Switched from machines to free weights at the gym this week.',
				'Started doing mobility work every evening after sitting at a desk all day.',
			],
			[
				'My squat went up by ten kilograms and my back feels much stronger.',
				'Keeping the heart rate in the easy zone made the long run far less painful.',
				'Protein at every meal and eight hours of sleep matter more than any supplement.',
				'Progressive overload is simple: a little more weight or one more repetition each week.',
			],
			[
				'Sore everywhere, but in the best possible way.',
				'The hardest part was just showing up on the days I did not feel like it.',
				'Looking for a good plan to prepare for a half marathon in the spring.',
				'Consistency beats intensity every single time.',
			],
		],
		uk: [
			[
				'Завершив перший місяць силових тренувань тричі на тиждень.',
				'Сьогодні вранці вперше пробіг десять кілометрів без зупинок.',
				'Цього тижня в залі перейшов із тренажерів на вільні ваги.',
				'Почав щовечора робити вправи на мобільність після цілого дня за столом.',
			],
			[
				'Присідання зросли на десять кілограмів, і спина відчувається набагато сильнішою.',
				'Пульс у легкій зоні зробив довгий біг значно менш болісним.',
				'Білок у кожному прийомі їжі та вісім годин сну важать більше за будь-які добавки.',
				'Прогресивне навантаження просте: трохи більше ваги або ще одне повторення щотижня.',
			],
			[
				'Болить усе, але в найкращому сенсі.',
				'Найважче було просто прийти в ті дні, коли не хотілося.',
				'Шукаю добрий план підготовки до півмарафону навесні.',
				'Регулярність щоразу перемагає інтенсивність.',
			],
		],
		ru: [
			[
				'Закончил первый месяц силовых тренировок три раза в неделю.',
				'Сегодня утром впервые пробежал десять километров без остановок.',
				'На этой неделе в зале перешёл с тренажёров на свободные веса.',
				'Начал каждый вечер делать упражнения на мобильность после целого дня за столом.',
			],
			[
				'Присед вырос на десять килограммов, и спина ощущается намного сильнее.',
				'Пульс в лёгкой зоне сделал длинный бег гораздо менее мучительным.',
				'Белок в каждом приёме пищи и восемь часов сна важнее любых добавок.',
				'Прогрессивная нагрузка проста: чуть больше веса или ещё одно повторение каждую неделю.',
			],
			[
				'Болит всё, но в лучшем смысле.',
				'Тяжелее всего было просто прийти в те дни, когда не хотелось.',
				'Ищу хороший план подготовки к полумарафону весной.',
				'Регулярность каждый раз побеждает интенсивность.',
			],
		],
	},
	music: {
		en: [
			[
				'Went to a small jazz club last night and the quartet was incredible.',
				'Finally learned the intro to my favourite song on the guitar.',
				'The new album from my favourite band has been on repeat all week.',
				'Spent the evening digging through old vinyl records at a flea market.',
			],
			[
				'The drummer kept shifting the rhythm in ways I could not predict.',
				'Fingerpicking is slow at first, but the muscle memory arrives eventually.',
				'The production is warm and the bass lines are surprisingly melodic.',
				'Vinyl has a crackle and warmth that streaming simply cannot copy.',
			],
			[
				'Music like this makes the whole week better.',
				'Does anyone have recommendations for similar artists?',
				'I need to practise more, but it feels great to improve.',
				'Live shows are always worth the ticket price.',
			],
		],
		uk: [
			[
				'Учора ввечері був у маленькому джазовому клубі, і квартет був неймовірний.',
				'Нарешті вивчив на гітарі вступ до моєї улюбленої пісні.',
				'Новий альбом улюбленого гурту весь тиждень на повторі.',
				'Провів вечір, перебираючи старі вінілові платівки на блошиному ринку.',
			],
			[
				'Барабанщик постійно змінював ритм так, що передбачити його було неможливо.',
				'Фінґерстайл спершу йде повільно, але м’язова пам’ять з’являється згодом.',
				'Звук теплий, а басові партії напрочуд мелодійні.',
				'Вініл має потріскування й теплоту, які стрімінг просто не може повторити.',
			],
			[
				'Від такої музики весь тиждень стає кращим.',
				'Хтось може порадити схожих виконавців?',
				'Треба більше практикуватися, але приємно відчувати прогрес.',
				'Концерти завжди варті ціни квитка.',
			],
		],
		ru: [
			[
				'Вчера вечером был в маленьком джазовом клубе, и квартет был невероятный.',
				'Наконец выучил на гитаре вступление к любимой песне.',
				'Новый альбом любимой группы всю неделю на повторе.',
				'Провёл вечер, перебирая старые виниловые пластинки на барахолке.',
			],
			[
				'Барабанщик постоянно менял ритм так, что предугадать его было невозможно.',
				'Фингерстайл сначала идёт медленно, но мышечная память приходит со временем.',
				'Звук тёплый, а басовые партии на удивление мелодичные.',
				'У винила есть треск и тепло, которые стриминг просто не может повторить.',
			],
			[
				'От такой музыки вся неделя становится лучше.',
				'Кто-нибудь может посоветовать похожих исполнителей?',
				'Надо больше практиковаться, но приятно чувствовать прогресс.',
				'Концерты всегда стоят цены билета.',
			],
		],
	},
	pets: {
		en: [
			[
				'We adopted a rescue puppy from the shelter last weekend.',
				'My cat knocked a glass off the table again this morning.',
				'Took our dog to the vet for his yearly vaccinations today.',
				'Our new kitten has finally started using the scratching post.',
			],
			[
				'He is shy at first, but already follows me from room to room.',
				'She sits on the windowsill for hours watching the birds outside.',
				'The vet says a small change in his food will help with the itching.',
				'Short walks three times a day work better than one long walk for her.',
			],
			[
				'The house is a lot louder and a lot happier.',
				'Pets really do make every ordinary day better.',
				'Any advice on toys that survive a puppy with sharp teeth?',
				'I cannot imagine coming home to an empty flat anymore.',
			],
		],
		uk: [
			[
				'Минулими вихідними ми взяли цуценя з притулку.',
				'Мій кіт сьогодні вранці знову скинув склянку зі столу.',
				'Сьогодні возили нашого пса до ветеринара на щорічні щеплення.',
				'Наше нове кошеня нарешті почало користуватися кігтеточкою.',
			],
			[
				'Спершу він сором’язливий, але вже ходить за мною з кімнати в кімнату.',
				'Вона годинами сидить на підвіконні й дивиться на птахів надворі.',
				'Ветеринар каже, що невелика зміна корму допоможе зі свербінням.',
				'Для неї три короткі прогулянки на день працюють краще за одну довгу.',
			],
			[
				'У домі стало набагато гучніше й набагато радісніше.',
				'Домашні улюбленці справді роблять кожен звичайний день кращим.',
				'Порадьте іграшки, які переживуть цуценя з гострими зубами.',
				'Уже не уявляю, як повертатися в порожню квартиру.',
			],
		],
		ru: [
			[
				'В прошлые выходные мы взяли щенка из приюта.',
				'Мой кот сегодня утром снова скинул стакан со стола.',
				'Сегодня возили нашего пса к ветеринару на ежегодные прививки.',
				'Наш новый котёнок наконец начал пользоваться когтеточкой.',
			],
			[
				'Сначала он стеснительный, но уже ходит за мной из комнаты в комнату.',
				'Она часами сидит на подоконнике и смотрит на птиц на улице.',
				'Ветеринар говорит, что небольшая смена корма поможет с зудом.',
				'Для неё три короткие прогулки в день работают лучше одной длинной.',
			],
			[
				'В доме стало намного громче и намного радостнее.',
				'Домашние питомцы действительно делают каждый обычный день лучше.',
				'Посоветуйте игрушки, которые переживут щенка с острыми зубами.',
				'Уже не представляю, как возвращаться в пустую квартиру.',
			],
		],
	},
	travel: {
		en: [
			[
				'Just got back from a week of hiking in the mountains.',
				'Booked a cheap flight to Lisbon for the long weekend.',
				'Spent three days exploring the old town on foot with only a backpack.',
				'Took the night train across the country for the first time.',
			],
			[
				'The trail was steep, but the view from the pass was worth every step.',
				'Local markets have the best food and it costs almost nothing.',
				'Travelling light means you can change plans whenever you like.',
				'Waking up to a new landscape outside the window is hard to beat.',
			],
			[
				'Already planning the next trip.',
				'Anyone been there and can recommend a good hostel?',
				'The best memories are always the unplanned ones.',
				'I need a longer holiday, a week is never enough.',
			],
		],
		uk: [
			[
				'Щойно повернувся з тижневого походу в гори.',
				'Забронював дешевий переліт до Лісабона на довгі вихідні.',
				'Три дні досліджував старе місто пішки з одним лише рюкзаком.',
				'Вперше проїхав через всю країну нічним потягом.',
			],
			[
				'Стежка була крутою, але вид з перевалу вартий кожного кроку.',
				'На місцевих ринках найсмачніша їжа, і коштує вона майже нічого.',
				'Подорож із малим багажем означає, що можна змінювати плани будь-коли.',
				'Прокинутися й побачити за вікном новий краєвид — це складно перевершити.',
			],
			[
				'Уже планую наступну подорож.',
				'Хтось був там і може порадити хороший хостел?',
				'Найкращі спогади завжди ті, що були незаплановані.',
				'Потрібна довша відпустка, тижня ніколи не вистачає.',
			],
		],
		ru: [
			[
				'Только что вернулся из недельного похода в горы.',
				'Забронировал дешёвый перелёт в Лиссабон на длинные выходные.',
				'Три дня исследовал старый город пешком с одним лишь рюкзаком.',
				'Впервые проехал через всю страну ночным поездом.',
			],
			[
				'Тропа была крутой, но вид с перевала стоил каждого шага.',
				'На местных рынках самая вкусная еда, и стоит она почти ничего.',
				'Путешествие с малым багажом означает, что можно менять планы когда угодно.',
				'Проснуться и увидеть за окном новый пейзаж — это сложно превзойти.',
			],
			[
				'Уже планирую следующую поездку.',
				'Кто-нибудь был там и может посоветовать хороший хостел?',
				'Лучшие воспоминания всегда те, что были незапланированными.',
				'Нужен более долгий отпуск, недели никогда не хватает.',
			],
		],
	},
	// eslint-disable-next-line @typescript-eslint/naming-convention -- taxonomy key
	video_games: {
		en: [
			[
				'Finally finished the story of that huge open-world role-playing game.',
				'Spent the whole weekend stuck on the final boss of a tough action game.',
				'Started a new strategy campaign and lost track of time completely.',
				'Played a co-op shooter with friends until three in the morning.',
			],
			[
				'The combat is tight, and every upgrade changes how you play.',
				'The graphics are gorgeous, but the frame rate drops in crowded areas.',
				'The soundtrack alone makes the whole game worth playing.',
				'Matchmaking is quick and the weapon balance finally feels fair.',
			],
			[
				'One more turn and then I really will go to sleep.',
				'Is the expansion worth buying at full price?',
				'Games like this remind me why I love the hobby.',
				'Now I need a new game to play, any recommendations?',
			],
		],
		uk: [
			[
				'Нарешті пройшов сюжет тієї величезної рольової гри з відкритим світом.',
				'Увесь вікенд застряг на фінальному босі складної екшн-гри.',
				'Почав нову кампанію в стратегії й повністю втратив лік часу.',
				'Грав у кооперативний шутер з друзями до третьої ночі.',
			],
			[
				'Бойова система чітка, і кожне покращення змінює стиль гри.',
				'Графіка чудова, але частота кадрів падає в людних місцях.',
				'Один лише саундтрек робить гру вартою проходження.',
				'Підбір гравців швидкий, а баланс зброї нарешті здається чесним.',
			],
			[
				'Ще один хід — і справді піду спати.',
				'Чи варте доповнення покупки за повну ціну?',
				'Такі ігри нагадують, чому я люблю це хобі.',
				'Тепер потрібна нова гра, є поради?',
			],
		],
		ru: [
			[
				'Наконец прошёл сюжет той огромной ролевой игры с открытым миром.',
				'Весь уикенд застрял на финальном боссе сложной экшн-игры.',
				'Начал новую кампанию в стратегии и полностью потерял счёт времени.',
				'Играл в кооперативный шутер с друзьями до трёх ночи.',
			],
			[
				'Боевая система чёткая, и каждое улучшение меняет стиль игры.',
				'Графика прекрасная, но частота кадров падает в людных местах.',
				'Один только саундтрек делает игру достойной прохождения.',
				'Подбор игроков быстрый, а баланс оружия наконец кажется честным.',
			],
			[
				'Ещё один ход — и правда пойду спать.',
				'Стоит ли дополнение покупки по полной цене?',
				'Такие игры напоминают, почему я люблю это хобби.',
				'Теперь нужна новая игра, есть советы?',
			],
		],
	},
	movies: {
		en: [
			[
				'Watched a slow, beautiful science fiction film at the cinema last night.',
				'Rewatched my favourite thriller from the nineties this weekend.',
				'Saw a small independent drama that nobody was talking about.',
				'Went to a documentary screening followed by a talk with the director.',
			],
			[
				'The cinematography alone is worth the ticket, every frame is a painting.',
				'The twist at the end completely changes how you see the first hour.',
				'The lead actor carries the entire film with barely any dialogue.',
				'The director clearly spent years on research and it shows in every scene.',
			],
			[
				'Still thinking about the final scene.',
				'Highly recommend it if you enjoy films that make you think.',
				'Any suggestions for something similar to watch next?',
				'Some films stay with you for days.',
			],
		],
		uk: [
			[
				'Учора ввечері дивився в кінотеатрі повільний красивий науково-фантастичний фільм.',
				'На вихідних передивився мій улюблений трилер дев’яностих.',
				'Подивився невелику незалежну драму, про яку ніхто не говорив.',
				'Ходив на показ документального фільму з розмовою з режисером.',
			],
			[
				'Одна лише операторська робота варта квитка, кожен кадр — як картина.',
				'Поворот наприкінці повністю змінює те, як сприймаєш першу годину.',
				'Головний актор тримає весь фільм майже без діалогів.',
				'Режисер явно роками працював над дослідженням, і це видно в кожній сцені.',
			],
			[
				'Досі думаю про фінальну сцену.',
				'Раджу, якщо любите фільми, які змушують думати.',
				'Порадьте щось схоже, що подивитися далі?',
				'Деякі фільми залишаються з тобою на кілька днів.',
			],
		],
		ru: [
			[
				'Вчера вечером смотрел в кинотеатре медленный красивый научно-фантастический фильм.',
				'На выходных пересмотрел мой любимый триллер девяностых.',
				'Посмотрел небольшую независимую драму, о которой никто не говорил.',
				'Ходил на показ документального фильма с беседой с режиссёром.',
			],
			[
				'Одна только операторская работа стоит билета, каждый кадр — как картина.',
				'Поворот в конце полностью меняет то, как воспринимаешь первый час.',
				'Главный актёр держит весь фильм почти без диалогов.',
				'Режиссёр явно годами работал над исследованием, и это видно в каждой сцене.',
			],
			[
				'До сих пор думаю о финальной сцене.',
				'Советую, если любите фильмы, которые заставляют думать.',
				'Посоветуйте что-нибудь похожее, что посмотреть дальше?',
				'Некоторые фильмы остаются с тобой на несколько дней.',
			],
		],
	},
	gardening: {
		en: [
			[
				'Planted tomatoes, peppers and basil in the raised beds this weekend.',
				'The apple tree in the back garden finally gave its first harvest.',
				'Spent the morning pruning the roses and clearing the flower beds.',
				'Started a small compost heap at the end of the garden.',
			],
			[
				'A layer of mulch keeps the soil moist and the weeds under control.',
				'Watering early in the morning is much better than in the evening heat.',
				'The seedlings need plenty of light and should be hardened off slowly.',
				'Kitchen scraps and dry leaves turn into rich soil within a few months.',
			],
			[
				'Nothing tastes as good as vegetables you grew yourself.',
				'Hoping the frost stays away until the beans are done.',
				'Any advice on dealing with slugs without chemicals?',
				'Gardening is slow, but it is the best kind of therapy.',
			],
		],
		uk: [
			[
				'На вихідних посадив томати, перець і базилік у підвищені грядки.',
				'Яблуня на задньому дворі нарешті дала перший урожай.',
				'Провів ранок, обрізаючи троянди й прибираючи клумби.',
				'Заклав невелику компостну купу наприкінці саду.',
			],
			[
				'Шар мульчі тримає ґрунт вологим, а бур’яни під контролем.',
				'Поливати рано вранці набагато краще, ніж у вечірню спеку.',
				'Розсаді потрібно багато світла, і її слід загартовувати поступово.',
				'Кухонні залишки й сухе листя за кілька місяців перетворюються на родючий ґрунт.',
			],
			[
				'Ніщо не смакує так, як овочі, вирощені власноруч.',
				'Сподіваюся, заморозки не прийдуть, доки не дозріє квасоля.',
				'Чи є поради, як боротися зі слимаками без хімії?',
				'Садівництво повільне, але це найкраща терапія.',
			],
		],
		ru: [
			[
				'На выходных посадил томаты, перец и базилик в приподнятые грядки.',
				'Яблоня на заднем дворе наконец дала первый урожай.',
				'Провёл утро, обрезая розы и убирая клумбы.',
				'Заложил небольшую компостную кучу в конце сада.',
			],
			[
				'Слой мульчи держит почву влажной, а сорняки под контролем.',
				'Поливать рано утром гораздо лучше, чем в вечернюю жару.',
				'Рассаде нужно много света, и её следует закалять постепенно.',
				'Кухонные остатки и сухие листья за несколько месяцев превращаются в плодородную почву.',
			],
			[
				'Ничто не вкусно так, как овощи, выращенные своими руками.',
				'Надеюсь, заморозки не придут, пока не созреет фасоль.',
				'Есть советы, как бороться со слизнями без химии?',
				'Садоводство медленное, но это лучшая терапия.',
			],
		],
	},
	// eslint-disable-next-line @typescript-eslint/naming-convention -- taxonomy key
	software_development: {
		en: [
			[
				'Spent the whole day tracking down a race condition in our job queue.',
				'Finally refactored the legacy module that nobody wanted to touch.',
				'Migrated our service from a monolith endpoint to a small microservice.',
				'Wrote my first real pull request in a new programming language.',
			],
			[
				'The bug only appeared under load, so logging and timestamps saved me.',
				'Adding tests first made the refactoring much less frightening.',
				'Strict types caught three mistakes before the code even ran.',
				'Code review comments are the fastest way to learn a new codebase.',
			],
			[
				'Deleting more code than I wrote today feels great.',
				'Does anyone have a good approach to naming things consistently?',
				'Simple solutions always age better than clever ones.',
				'Time to push, merge and finally go home.',
			],
		],
		uk: [
			[
				'Увесь день шукав стан гонитви в нашій черзі завдань.',
				'Нарешті зарефакторив застарілий модуль, до якого ніхто не хотів торкатися.',
				'Переніс наш сервіс із монолітного ендпоінта на невеликий мікросервіс.',
				'Написав свій перший справжній пул-реквест новою мовою програмування.',
			],
			[
				'Помилка з’являлася лише під навантаженням, тож мене врятували логи й мітки часу.',
				'Тести, написані першими, зробили рефакторинг значно менш страшним.',
				'Сувора типізація виявила три помилки ще до запуску коду.',
				'Коментарі в код-рев’ю — найшвидший спосіб вивчити нову кодову базу.',
			],
			[
				'Приємно видалити сьогодні більше коду, ніж написав.',
				'Чи є добрий підхід до послідовного іменування речей?',
				'Прості рішення завжди старіють краще за хитромудрі.',
				'Час пушити, мерджити й нарешті йти додому.',
			],
		],
		ru: [
			[
				'Весь день искал состояние гонки в нашей очереди задач.',
				'Наконец зарефакторил устаревший модуль, к которому никто не хотел прикасаться.',
				'Перенёс наш сервис с монолитного эндпоинта на небольшой микросервис.',
				'Написал свой первый настоящий пул-реквест на новом языке программирования.',
			],
			[
				'Ошибка появлялась только под нагрузкой, так что меня спасли логи и метки времени.',
				'Тесты, написанные первыми, сделали рефакторинг гораздо менее страшным.',
				'Строгая типизация поймала три ошибки ещё до запуска кода.',
				'Комментарии в код-ревью — самый быстрый способ изучить новую кодовую базу.',
			],
			[
				'Приятно удалить сегодня больше кода, чем написал.',
				'Есть ли хороший подход к последовательному именованию вещей?',
				'Простые решения всегда стареют лучше, чем хитроумные.',
				'Пора пушить, мерджить и наконец идти домой.',
			],
		],
	},
};

/** One text of `topic` in `lang`: a statement, a detail and a reaction picked by `pick`. */
export function compose(topic: string, lang: Lang, pick: (n: number) => number): string {
	const parts = TOPICS[topic][lang];

	return parts.map((list) => list[pick(list.length)]).join(' ');
}
