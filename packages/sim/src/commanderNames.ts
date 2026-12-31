/**
 * Namn för nyutnämnda divisions- och kårchefer (commanders.ts), när nationens namngivna befälhavare
 * inte räcker till. Vanliga för- och efternamn i landet; personerna är påhittade.
 */
import type { NationTag } from "./state.js";

interface Pool {
  first: string[];
  last: string[];
}
const p = (first: string, last: string): Pool => ({ first: first.split(" "), last: last.split(" ").map((n) => n.replace("_", " ")) });

const POOLS: Record<string, Pool> = {
  german: p("Karl Hans Otto Werner Friedrich Kurt Ernst Wilhelm Heinz Rudolf Walter Georg", "Becker Hoffmann Schäfer Koch Richter Klein Wolf Neumann Schwarz Zimmermann Krüger Hartmann Lange Krause Lehmann Köhler Maier Huber Kaiser Fuchs Vogel Seidel Winkler Lorenz Baumann Franke Albrecht Schuster Böhm Kraus Ziegler Brandt Haas Schreiber Graf Dietrich Kühn Pohl Horn Busse"),
  british: p("John William George Henry Charles Edward Robert Arthur Thomas James Hugh Geoffrey", "Harris Walker Turner Bennett Cooper Ward Hughes Edwards Carter Mitchell Parker Collins Morgan Bailey Shaw Marshall Palmer Mason Hunt Holmes Knight Barnes Fletcher Lawson Grant Hamilton Crawford Pearson Webb Hayward Stanton Ashford"),
  american: p("John Robert William James Charles George Joseph Edward Frank Harold Raymond Paul", "Miller Davis Wilson Anderson Thompson Moore Martin Jackson White Harris Clark Lewis Robinson Walker Young Allen King Wright Scott Hill Green Adams Baker Nelson Carter Mitchell Roberts Turner Phillips Campbell Parker Evans Stewart Morris Rogers Reed Cook Bell Murphy Bailey"),
  french: p("Jean Pierre Henri André Louis Paul Marcel Georges Robert Charles Maurice René", "Martin Bernard Dubois Moreau Laurent Lefebvre Roux Fournier Girard Bonnet Mercier Dupont Lambert Fontaine Rousseau Vincent Faure Garnier Chevalier Legrand Gauthier Perrin Morel Lemoine Renaud Marchand Colin Picard Barbier Arnaud"),
  italian: p("Giovanni Giuseppe Antonio Mario Luigi Francesco Carlo Pietro Vincenzo Alberto Enrico Ugo", "Rossi Ferrari Russo Bianchi Romano Colombo Ricci Marino Greco Bruno Gallo Conti Mancini Costa Giordano Rizzo Lombardi Moretti Barbieri Fontana Santoro Mariani Rinaldi Caruso Ferrara Galli Martini Leone Longo Gentile Martinelli Vitale"),
  russian: p("Ivan Nikolai Aleksandr Pavel Mikhail Vasily Dmitry Sergei Aleksei Pyotr Grigory Fyodor Viktor Yakov", "Ivanov Smirnov Volkov Sokolov Lebedev Kozlov Novikov Morozov Pavlov Semyonov Golubev Vinogradov Bogdanov Vorobyov Fyodorov Mikhailov Belyaev Tarasov Belov Komarov Orlov Kiselyov Makarov Andreyev Kovalyov Ilyin Gusev Titov Kuzmin Kudryavtsev Baranov Kulikov Alekseyev Stepanov Yakovlev Sorokin Sergeyev Romanov Zakharov Borisov Korolyov Gerasimov Ponomaryov Grigoryev Lazarev Medvedev Yershov Nikitin Sobolev Ryabov"),
  japanese: p("Takeshi Kenji Hiroshi Masao Kiyoshi Shigeru Saburo Isamu Tadashi Noboru Minoru Yoshio", "Sato Suzuki Takahashi Watanabe Ito Yamamoto Nakamura Kobayashi Kato Yoshida Yamada Sasaki Matsumoto Inoue Kimura Hayashi Shimizu Saito Mori Ikeda Hashimoto Ishikawa Ogawa Goto Okada Hasegawa Fujita Murakami Kondo Ishii Sakamoto Endo"),
  chinese: p("Wei Jun Guoqiang Zhiyuan Jianguo Wenbin Shaowu Yongchang Defu Hanzhang Boling Tianxiang", "Wang Li Zhang Liu Chen Yang Zhao Huang Zhou Wu Xu Sun Hu Zhu Gao Lin He Guo Ma Luo Liang Song Zheng Xie Han Tang Feng Yu Dong Xiao Cheng Cao Yuan Deng"),
  polish: p("Jan Stanisław Józef Tadeusz Kazimierz Władysław Zygmunt Stefan Marian Henryk", "Nowak Kowalski Wiśniewski Wójcik Kamiński Lewandowski Zieliński Szymański Woźniak Dąbrowski Kozłowski Jankowski Mazur Krawczyk Piotrowski Grabowski Pawłowski Michalski Król Wieczorek Jabłoński Wróbel Majewski Olszewski Stępień Malinowski"),
  finnish: p("Eino Toivo Väinö Lauri Veikko Kaarlo Arvo Uuno Reino Aarne", "Korhonen Virtanen Mäkinen Nieminen Mäkelä Hämäläinen Laine Heikkinen Koskinen Järvinen Lehtonen Saarinen Salminen Heinonen Niemi Rantanen Karjalainen Jokinen"),
  scandinavian: p("Erik Lars Nils Karl Gustaf Olof Einar Harald Sven Arne", "Berg Lindberg Lund Dahl Holm Nyström Hansen Larsen Nilsson Eriksson Persson Strand Bakke Sandberg Hagen Lindqvist Andersen Moen"),
  romanian: p("Ion Gheorghe Constantin Nicolae Mihai Vasile Dumitru Ștefan Alexandru Petre", "Popescu Ionescu Popa Radu Dumitru Stan Stoica Gheorghiu Matei Ciobanu Rusu Marin Tudor Dobre Barbu Nistor Florea Oprea Dinu Manole Preda"),
  hungarian: p("István László József Sándor Ferenc János Károly Gyula Lajos Zoltán", "Nagy Kovács Tóth Szabó Horváth Varga Kiss Molnár Németh Farkas Balogh Papp Takács Juhász Mészáros Simon Rácz Fekete Szilágyi"),
  southslavic: p("Milan Dragan Petar Nikola Jovan Stevan Georgi Dimitar Boris Ivan", "Petrović Jovanović Nikolić Marković Đorđević Pavlović Horvat Kovačević Popović Ilić Stanković Savić Todorović Lukić"),
  bulgarian: p("Georgi Dimitar Ivan Nikola Stefan Petar Todor Hristo Boris Vasil", "Dimitrov Ivanov Georgiev Petrov Nikolov Hristov Stoyanov Todorov Angelov Vasilev Marinov Iliev"),
  slovak: p("Ján Jozef Štefan Michal Juraj Pavol", "Horváth Kováč Varga Tóth Nagy Baláž Molnár Krajčí Novák Polák"),
  greek: p("Georgios Ioannis Konstantinos Dimitrios Nikolaos Panagiotis Christos Vasileios", "Papadopoulos Vlachos Angelopoulos Nikolaidis Georgiou Oikonomou Karagiannis Makris Dimitriou Papageorgiou Konstantinidis Alexiou"),
  turkish: p("Mehmet Mustafa Ahmet Ali Hüseyin Hasan İbrahim Osman Yusuf Kemal", "Yılmaz Kaya Demir Şahin Çelik Yıldız Aydın Öztürk Arslan Doğan Kılıç Aslan Çetin Kara Koç Kurt"),
  spanish: p("José Antonio Manuel Francisco Juan Carlos Luis Miguel Rafael Fernando", "García Fernández González Rodríguez López Martínez Sánchez Pérez Gómez Díaz Moreno Muñoz Álvarez Romero Alonso Gutiérrez Navarro Torres Domínguez Vázquez Ramos Gil Ramírez Serrano"),
  portuguese: p("João José António Manuel Francisco Luís Carlos Pedro Paulo Joaquim", "Silva Santos Ferreira Pereira Oliveira Costa Rodrigues Martins Sousa Fernandes Gonçalves Gomes Lopes Marques Almeida Ribeiro Pinto Carvalho Teixeira"),
  dutch: p("Jan Pieter Willem Hendrik Cornelis Johannes Dirk Gerrit", "de_Jong Jansen de_Vries Bakker Visser Smit Meijer Mulder Bos Vos Peters Hendriks Dekker Brouwer Dijkstra Maes Jacobs Mertens Willems Claes"),
  baltic: p("Jānis Kārlis Jonas Antanas Juozas Jaan Karl August", "Bērziņš Kalniņš Ozoliņš Kazlauskas Petrauskas Jankauskas Tamm Saar Sepp Mägi"),
  arabic: p("Muhammad Ahmad Ali Hassan Mahmud Ibrahim Abdullah Khalid Yusuf Salim", "al-Khatib al-Najjar al-Masri Haddad Hamdan al-Amin Salih Nasser Mansur al-Hashimi Farouk al-Rashid"),
  persian: p("Reza Ali Hossein Mohammad Hassan Ahmad Mahmoud Karim", "Ahmadi Hosseini Karimi Mohammadi Rahimi Sadeghi Moradi Jafari Rezaei Kazemi Akbari Noori"),
  thai: p("Somchai Prasert Chalerm Sawat Prayun Boonmee", "Suwan Srisai Thongchai Rattanakul Chaiyasit Saengthong Wongsa Phromma"),
  mongolian: p("Dorj Bat Ganbold Sükh Tömör Damdin", "Baatar Bold Erdene Gantömör Lkhagva Sambuu Namjil Dash"),
  filipino: p("José Manuel Vicente Fidel Ramón Guillermo", "Reyes Santos Cruz Bautista Ocampo Garcia Mendoza Aquino Villanueva Castillo"),
  himalayan: p("Tenzin Dorje Padma Bir Dhan Tsering", "Shamsher Thapa Rana Gurung Norbu Wangyal Namgyal Basnet"),
};

const NATION_POOL: Record<NationTag, string> = {
  GER: "german", AUS: "german", SWI: "german",
  ENG: "british", CAN: "british", AST: "british", NZL: "british", SAF: "british", IRE: "british",
  USA: "american", LIB: "american",
  FRA: "french", BEL: "french", LUX: "french", HAI: "french",
  ITA: "italian",
  SOV: "russian",
  JAP: "japanese",
  CHI: "chinese", CHC: "chinese", MAN: "chinese", SIK: "chinese",
  POL: "polish", FIN: "finnish",
  SWE: "scandinavian", NOR: "scandinavian", DEN: "scandinavian", ICL: "scandinavian",
  ROM: "romanian", HUN: "hungarian", YUG: "southslavic", ALB: "southslavic", BUL: "bulgarian", SLK: "slovak", CZE: "slovak",
  GRE: "greek", TUR: "turkish",
  POR: "portuguese", BRA: "portuguese",
  HOL: "dutch", LAT: "baltic", LIT: "baltic", EST: "baltic",
  IRQ: "arabic", EGY: "arabic", SAU: "arabic", YEM: "arabic", OMN: "arabic",
  PER: "persian", AFG: "persian",
  SIA: "thai", MON: "mongolian", PHI: "filipino", TIB: "himalayan", NEP: "himalayan", BHU: "himalayan",
};

/** Namnförrådet för en nation; Latinamerika och övriga får spanska namn. */
export function namePool(tag: NationTag): Pool {
  return POOLS[NATION_POOL[tag] ?? "spanish"]!;
}
