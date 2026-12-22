# Prompts used

The following prompts were used in chronological order (in Swedish).

-----
## Version 1

Jag vill göra en app till min android surfplatta som gör det möjligt att använda den som en ritplatta till datorn.
Krav:
Trådlös kommunikation mellan enheter
Stöd för vänster/högerklick

---------
-----
 Helt okej utkast. Buggar:

 1. Stylus läget täcker bara en del av datorns bildskärm. Det går bara att rita inom ett visst begränsat läge i det övre vänstra hörnet. 

 2. Fingerläget flyttar inte på muspekaren.

 3. Jag vill ha möjlighet att se vart musen befinner sig när jag hovrar över surfplattan med min stylus, och kunna flytta den utan att aktivera ett vänsterklick.

 Förslag på ändrad funktionalitet:
 1. Finger touch flyttar endast muspekaren över skärmen, like en touchpad på en laptop.
 2. Rita med styluspennan täcker hela skärmen. 
 3. Att hovra med styluspennan flyttar på muspekaren likt en touchpad på en laptop, men med touch så trycks vänsterklick ned för att kunna exempelvis rita.
 4. Dubbelklicka med stylus motsvarar en högerklick.
 5. Kortare parningskoder, 6 tecken långa. 

--------------

Ännu bättre utkast.

Vidareutvecklingar:
1. En inställning i suftplatteläget för om man vill mappa en position på suftplattan direkt till motsvarande poistion på datorn, eller om man vill ackumulera positionen. Det vill säga: Oavsett vart på surftplattan man rör sig så utgår den ifrån muspekarens nuvarande position och fortsätter flytta därefter. Så att dra fingret 10 pixlar gör att musen dras 10 pixlar (med omskalning) oavsett vart på surftplattan man gör rörelsen.
2. En scrollfunktion, om man drar med två fingrar så scrollar man på datorn, på samma sätt som en touchpad scrollar på en laptop. 

------

## Version 2

