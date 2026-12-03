// v187: checking what people type, as they type it, on every form in Trothen.
//
// The server checks everything again (src/validators.js); this is so people see the problem
// at once, next to the field, in plain words, instead of after pressing the button.
//   - dates: only real dates, and only the days that make sense (no expiry date in the past,
//     no "bought on" date in the future, check-out after check-in, due date after the invoice date)
//   - names, addresses and descriptions: words, not only symbols or emoji; no < > tags or code
//   - emails and phone numbers: the right shape
//   - money: no minus amounts, at most 2 decimals
// A button that sends a form is held back while a filled-in field on it is wrong, and the
// first wrong field is shown.
(function () {
  'use strict';
  if (window.__trothenValidate) return; window.__trothenValidate = true;

  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const years = (n) => day(Math.round(n * 365.25));
  // v191: in Spanish too (tr() translates English sentences; t() was the wrong function)
  const T = (s) => (typeof window.tr === 'function' ? window.tr(s) : s);
  try {
    if (typeof ES_TEXT === 'object') Object.assign(ES_TEXT, {
      'To change your email, enter your current password.': 'Para cambiar tu correo electrónico, escribe tu contraseña actual.',
      'Change email': 'Cambiar correo',
      "learned from {n} pins": "aprendido de {n} marcadores",
      "Booking updates and payments by email too, the moment they happen": "Actualizaciones de reservas y pagos también por correo, en el momento en que ocurren",
      "Text me urgent updates": "Envíame por SMS las novedades urgentes",
      "Bookings, rides and payments by text message (SMS) too, the moment they happen. Useful when you have no data.": "Reservas, viajes y pagos también por SMS, en el momento en que ocurren. Útil cuando no tienes datos.",
      "New job matches, bookings, booking changes and payouts by email too, the moment they happen": "Nuevos trabajos, reservas, cambios y pagos también por correo, en el momento en que ocurren",
      "Bookings, rides, payments and payouts by text message (SMS) too, the moment they happen. Useful when you have no data.": "Reservas, viajes, pagos y cobros también por SMS, en el momento en que ocurren. Útil cuando no tienes datos.",
      "Approve the payment for your {p} on your phone": "Aprueba en tu teléfono el pago de tu {p}",
      "(enter your MoMo PIN). The pass is added as soon as it is approved; if it isn't approved within an hour, nothing is charged.": "(introduce tu PIN de MoMo). El pase se añade en cuanto se aprueba; si no se aprueba en una hora, no se cobra nada.",
      "Approve the payment on your phone": "Aprueba el pago en tu teléfono",
      "per seat": "por asiento",
      "Heading to": "Rumbo a",
      "{n} seat left": "queda {n} asiento",
      "{n} seats left": "quedan {n} asientos",
      "Other riders going the same way may share the car.": "Otros pasajeros que van en la misma dirección pueden compartir el coche.",
      "Book a seat · {p}": "Reservar un asiento · {p}",
      "Book {n} seats · {p}": "Reservar {n} asientos · {p}",
      "Book, pay cash": "Reservar, pagar en efectivo",
      "Add where you are getting off above (on the way), then find drivers again to book a seat.": "Añade arriba dónde te bajas (en el camino) y vuelve a buscar conductores para reservar un asiento.",
      "Shared rides going your way": "Viajes compartidos en tu dirección",
      "Cheaper: you pay for your seat only, and the driver may pick up other riders on the way. Each seat has its own PIN and payment.": "Más barato: pagas solo tu asiento, y el conductor puede recoger a otros pasajeros en el camino. Cada asiento tiene su propio PIN y pago.",
      "Or a ride of your own": "O un viaje solo para ti",
      "Add where you are getting off first": "Añade primero dónde te bajas",
      "Book a seat": "Reservar un asiento",
      "Book seats": "Reservar asientos",
      "shared ride": "viaje compartido",
      "Seat requested": "Asiento solicitado",
      "The driver accepts or declines in a few minutes.": "El conductor acepta o rechaza en unos minutos.",
      "Pay the driver in cash at the end, exactly the price shown.": "Paga al conductor en efectivo al final, exactamente el precio indicado.",
      "Could not book the seat": "No se pudo reservar el asiento",
      "Shared rides": "Viajes compartidos",
      "On": "Activado",
      "heading to {p}": "rumbo a {p}",
      "{a} of {b} seats booked": "{a} de {b} asientos reservados",
      "switches off by itself at": "se desactiva solo a las",
      "Switch off": "Desactivar",
      "Riders going your way book seats; you accept or decline each one. While shared rides are on you get no private ride requests. Switching off stops new seats; riders already booked carry on.": "Los pasajeros que van en tu dirección reservan asientos; aceptas o rechazas cada uno. Con los viajes compartidos activados no recibes solicitudes de viajes privados. Al desactivarlos no entran más asientos; los ya reservados siguen.",
      "Off. Switch on to carry several riders going your way, each paying for a seat, like a shared taxi.": "Desactivado. Actívalo para llevar a varios pasajeros que van en tu dirección, cada uno pagando su asiento, como un taxi compartido.",
      "Where are you heading?": "¿Hacia dónde vas?",
      "Search where you are heading": "Busca hacia dónde vas",
      "Free seats": "Asientos libres",
      "Price per seat": "Precio por asiento",
      "At least {m}, and no more than a whole private ride there.": "Al menos {m}, y no más que un viaje privado completo hasta allí.",
      "Switch on shared rides": "Activar viajes compartidos",
      "Set yourself Available first, then switch shared rides on.": "Ponte Disponible primero y luego activa los viajes compartidos.",
      "Choose where you are heading": "Elige hacia dónde vas",
      "Type the name of the place you are heading to": "Escribe el nombre del lugar hacia donde vas",
      "Type the price of a seat": "Escribe el precio de un asiento",
      "Shared rides are on": "Viajes compartidos activados",
      "Runs": "Recorre",
      "Runs through": "Recorre pasando por",
      "running": "recorriendo",
      "running through": "recorriendo, pasando por",
      "heading to": "rumbo a",
      "and back": "ida y vuelta",
      "Change the run, seats or price": "Cambiar el recorrido, los asientos o el precio",
      "Your last run": "Su último recorrido",
      "where you are": "donde está",
      "Use it": "Usarlo",
      "Where do you run?": "¿Qué recorrido hace?",
      "Riders whose pick-up and drop-off are both on your route, in your direction, can book. Add the places you pass through, so the route follows your road.": "Pueden reservar los pasajeros cuya recogida y bajada estén en su recorrido, en su sentido. Añada los lugares por donde pasa, para que el recorrido siga su camino.",
      "Where your run starts": "Dónde empieza su recorrido",
      "A place on the way": "Un lugar en el camino",
      "Add a place on the way": "Añadir un lugar en el camino",
      "Where your run ends": "Dónde termina su recorrido",
      "I run back the same way (back and forth)": "Vuelvo por el mismo camino (ida y vuelta)",
      "Map of your run": "Mapa de su recorrido",
      "Save the changes": "Guardar los cambios",
      "Keep it as it was": "Dejarlo como estaba",
      "Change your run, seats or price. Riders already booked carry on.": "Cambie su recorrido, los asientos o el precio. Los pasajeros ya reservados siguen.",
      "Choose where your run ends": "Elija dónde termina su recorrido",
      "Type the name of the place your run ends": "Escriba el nombre del lugar donde termina su recorrido",
      "Type the name of the place your run starts": "Escriba el nombre del lugar donde empieza su recorrido",
      "Choose the place on the way, or remove it": "Elija el lugar en el camino, o quítelo",
      "Type the name of the place on the way": "Escriba el nombre del lugar en el camino",
      "Your run is changed": "Su recorrido ha cambiado",
      "Search where your run ends": "Busque dónde termina su recorrido",
      "Starts where you are now": "Empieza donde está ahora",
      "Search a place on the way": "Busque un lugar en el camino",
      "Name of the place (riders see it)": "Nombre del lugar (lo ven los pasajeros)",
      "No private rides near you right now.": "No hay viajes privados cerca en este momento.",
      "Your run starts at": "Su recorrido empieza en",
      "Your run ends at": "Su recorrido termina en",
      "Could not switch shared rides on": "No se pudieron activar los viajes compartidos",
      "Shared rides are off": "Viajes compartidos desactivados",
      "Could not switch it off": "No se pudo desactivar",
      "Shared ride: a seat request": "Viaje compartido: solicitud de asiento",
      "Shared ride: a request for seats": "Viaje compartido: solicitud de asientos",
      "{n} seat": "{n} asiento",
      "{n} seats": "{n} asientos",
      "Available for shared rides": "Disponible para viajes compartidos",
      "Riders going your way can book your free seats.": "Los pasajeros que van en tu dirección pueden reservar tus asientos libres.",
      "Shared ride: {n} seat. Other riders going the same way may share the car.": "Viaje compartido: {n} asiento. Otros pasajeros que van en la misma dirección pueden compartir el coche.",
      "Shared ride: {n} seats. Other riders going the same way may share the car.": "Viaje compartido: {n} asientos. Otros pasajeros que van en la misma dirección pueden compartir el coche.",
      "Shared ride: the driver may pick up or drop off other riders on the way. Check the plate, and give your PIN only to your driver.": "Viaje compartido: el conductor puede recoger o dejar a otros pasajeros en el camino. Comprueba la matrícula y da tu PIN solo a tu conductor.",
      "{n} passenger": "{n} pasajero",
      "{n} passengers": "{n} pasajeros",
      "Pick-up place": "Lugar de recogida",
      "Your location": "Tu ubicación",
      "whoever comes to you": "quien venga a buscarte",
      "Rough": "Aproximada",
      "Exact": "Exacta",
      "Map of the pinned place": "Mapa del lugar marcado",
      "Move the pin": "Mover el marcador",
      "Open in Google Maps": "Abrir en Google Maps",
      "The pin may be up to {m} m off. Move it to the exact spot, or add a landmark, so {who} can find you.": "El marcador puede estar hasta {m} m desviado. Muévelo al lugar exacto, o añade una referencia, para que {who} te encuentre.",
      "Change address": "Cambiar dirección",
      "Remove this place": "Quitar este lugar",
      "Remove": "Quitar",
      "Place removed": "Lugar quitado",
      "Minutes for the rider to pay": "Minutos para que el pasajero pague",
      "Fare agreed. Waiting for the rider to pay": "Tarifa acordada. Esperando que el pasajero pague",
      "Waiting for the rider to answer your fare": "Esperando que el pasajero responda a tu tarifa",
      "to pay": "para pagar",
      "Don't set off yet.": "No salgas todavía.",
      "Wait for the rider's answer.": "Espera la respuesta del pasajero.",
      "You'll be told the moment the rider pays. Then go to the pick-up.": "Se te avisará en cuanto el pasajero pague. Entonces ve a la recogida.",
      "If they accept, you'll be told at once.": "Si acepta, se te avisará enseguida.",
      "If they haven't paid by {t}, the ride is cancelled and you're free for other riders.": "Si no ha pagado a las {t}, el viaje se cancela y quedas libre para otros pasajeros.",
      "If they haven't answered by {t}, the request ends and you're free for other riders.": "Si no ha respondido a las {t}, la solicitud termina y quedas libre para otros pasajeros.",
      "Cancel this ride": "Cancelar este viaje",
      "1 day of no commission. It starts when you set yourself Available, or now if you tap Start.": "1 día sin comisión. Empieza cuando te pongas Disponible, o ahora si tocas Empezar.",
      "No pass running yet. App rides pay Trothen": "Aún no hay pase activo. Los viajes en la app pagan a Trothen",
      "Your {p} is ready": "Tu {p} está listo",
      "{n} days of no commission. It starts when you set yourself Available, or now if you tap Start.": "{n} días sin comisión. Empieza cuando te pongas Disponible, o ahora si tocas Empezar.",
      "Start it before": "Empiézalo antes del",
      "Start my pass now": "Empezar mi pase ahora",
      "{n} more passes waiting.": "{n} pases más en espera.",
      "{n} days left": "quedan {n} días",
      "{n} h left": "quedan {n} h",
      "A pass you buy waits until you set yourself Available (or tap Start), so no hours are lost. If you are Available when you buy, it starts at once. Buying a pass while one is running starts it when the first ends.": "El pase que compras espera hasta que te pongas Disponible (o toques Empezar), así no pierdes horas. Si estás Disponible al comprarlo, empieza enseguida. Si compras uno mientras otro está activo, empieza cuando termine el primero.",
      "It starts when you set yourself Available, or when you tap Start.": "Empieza cuando te pongas Disponible, o cuando toques Empezar.",
      "Pass bought. It is running.": "Pase comprado. Ya está activo.",
      "Pass bought. It is ready to start.": "Pase comprado. Listo para empezar.",
      "Your pass has started": "Tu pase ha empezado",
      "Could not start it": "No se pudo empezar",
      "to answer": "para responder",
      "{m} min {s} s left": "quedan {m} min {s} s",
      "trip": "viaje",
      "The rider tells you when you arrive": "El pasajero te lo dice al llegar",
      "You tell the driver when they arrive": "Se lo dices al conductor cuando llegue",
      "{d} from you": "a {d} de ti",
      "The rider answered your fare": "El pasajero respondió a tu tarifa",
      "Ride offer": "Oferta de viaje",
      "New ride request": "Nueva solicitud de viaje",
      "Cash": "Efectivo",
      "Paid in the app": "Pagado en la app",
      "You suggested {a}. The rider now offers {b}.": "Sugeriste {a}. El pasajero ahora ofrece {b}.",
      "Collect exactly this fare in cash at the end.": "Cobra exactamente esta tarifa en efectivo al final.",
      "The rider pays in the app before you go to them.": "El pasajero paga en la app antes de que vayas.",
      "Silence": "Silenciar",
      "Silenced": "Silenciado",
      "the driver": "el conductor",
      "Fare agreed. Pay to confirm your ride": "Tarifa acordada. Paga para confirmar tu viaje",
      "{who} goes to you as soon as you pay.": "{who} irá a por ti en cuanto pagues.",
      "Pay by": "Paga antes de las",
      "{who} suggests a fare": "{who} sugiere una tarifa",
      "You offered {a}.": "Ofreciste {a}.",
      "Suggest another fare": "Sugerir otra tarifa",
      "Waiting for {who} to answer": "Esperando la respuesta de {who}",
      "Waiting for {who} to accept": "Esperando que {who} acepte",
      "Your offer: {a}": "Tu oferta: {a}",
      "Fare: {a}": "Tarifa: {a}",
      "Driver {n} of up to {m}. If they can't take it, Trothen sends your offer to the next nearest driver by itself.": "Conductor {n} de hasta {m}. Si no puede, Trothen envía tu oferta al siguiente conductor más cercano.",
      "They can accept your offer or suggest another fare.": "Puede aceptar tu oferta o sugerir otra tarifa.",
      "If there is no answer, you are refunded automatically.": "Si no hay respuesta, se te reembolsa automáticamente.",
      "Cash ride: you pay the driver at the end.": "Viaje en efectivo: pagas al conductor al final.",
      "Cancel request": "Cancelar solicitud",
      "For {n}": "Para {n}",
      "How was your ride with {who}?": "¿Qué tal tu viaje con {who}?",
      "your driver": "tu conductor",
      "Your rating": "Tu calificación",
      "{n} stars": "{n} estrellas",
      "Add a comment (optional)": "Añade un comentario (opcional)",
      "Only the Trothen team and the driver see your words, not your full name.": "Solo el equipo de Trothen y el conductor ven tus palabras, no tu nombre completo.",
      "Not now": "Ahora no",
      "Send rating": "Enviar calificación",
      "Something serious happened? Use Report a problem on the ride instead, so the Trothen team can act on it.": "¿Pasó algo grave? Usa Informar de un problema en el viaje, para que el equipo de Trothen actúe.",
      "Terrible": "Pésimo",
      "Bad": "Malo",
      "Okay": "Normal",
      "Good": "Bueno",
      "Excellent": "Excelente",
      "What went well?": "¿Qué salió bien?",
      "What could be better?": "¿Qué podría mejorar?",
      "Safe driving": "Conducción segura",
      "Friendly": "Amable",
      "Clean vehicle": "Vehículo limpio",
      "On time": "Puntual",
      "Knew the way": "Conocía el camino",
      "Unsafe driving": "Conducción peligrosa",
      "Rude": "Grosero",
      "Late": "Tarde",
      "Dirty vehicle": "Vehículo sucio",
      "Wrong route": "Ruta equivocada",
      "Asked for more money": "Pidió más dinero",
      "Choose from 1 to 5 stars": "Elige de 1 a 5 estrellas",
      "Thank you": "Gracias",
      "Your rating helps keep rides on Trothen safe and good.": "Tu calificación ayuda a que los viajes en Trothen sean seguros y buenos.",
      "Could not send": "No se pudo enviar",
      "You rated {n} stars": "Calificaste con {n} estrellas",
      "Rate this ride": "Calificar este viaje",
      "Who is riding?": "¿Quién viaja?",
      "For me": "Para mí",
      "For someone else": "Para otra persona",
      "Rider's name": "Nombre del pasajero",
      "e.g. Mary Kollie": "p. ej. Mary Kollie",
      "Rider's phone number": "Teléfono del pasajero",
      "e.g. +231 77 123 4567": "p. ej. +231 77 123 4567",
      "Trothen texted them the driver, the plate, the PIN and a link to follow the trip. You can also send it yourself:": "Trothen le envió por SMS el conductor, la matrícula, el PIN y un enlace para seguir el viaje. También puede enviarlo usted:",
      "They agreed that I book this ride for them, that the driver gets their name and number, and that Trothen texts them the trip details.": "Aceptó que reserve este viaje por él o ella, que el conductor reciba su nombre y número, y que Trothen le envíe los datos del viaje por SMS.",
      "You pay and the ride stays on your account. You get the PIN and the driver's details to send them, and you can follow the trip live.": "Tú pagas y el viaje queda en tu cuenta. Recibes el PIN y los datos del conductor para enviárselos, y puedes seguir el viaje en directo.",
      "Type the rider's name": "Escribe el nombre del pasajero",
      "Type the rider's phone number, so the driver can call them": "Escribe el teléfono del pasajero, para que el conductor pueda llamarle",
      "Please confirm the rider agreed": "Confirma que el pasajero está de acuerdo",
      "Rider: {n}": "Pasajero: {n}",
      "booked by {b}": "reservado por {b}",
      "Call {n}": "Llamar a {n}",
      "Message {b} in the app": "Escribir a {b} en la app",
      "Someone booked this ride for the rider. The rider has the PIN from them. A phone call or SMS shows them your number.": "Otra persona reservó este viaje para el pasajero, que tiene el PIN. Una llamada o SMS le muestra tu número.",
      "Hi {n}, I booked you a Trothen ride.": "Hola {n}, te he reservado un viaje en Trothen.",
      "Driver: {d}, {v}{p}": "Conductor: {d}, {v}{p}",
      "plate": "matrícula",
      "Pick-up: {a}": "Recogida: {a}",
      "Your PIN: {p}. Check the plate, then give the driver this PIN. Never get in if the plate does not match.": "Tu PIN: {p}. Comprueba la matrícula y luego da este PIN al conductor. No subas nunca si la matrícula no coincide.",
      "Follow the trip: {u}": "Sigue el viaje: {u}",
      "Riding: {n}": "Viaja: {n}",
      "Send them the driver, the plate and the PIN:": "Envíale el conductor, la matrícula y el PIN:",
      "Send by SMS": "Enviar por SMS",
      "{n}'s trip PIN. Send it to them: they check the plate, then give the driver this PIN.": "PIN del viaje de {n}. Envíaselo: comprueba la matrícula y da este PIN al conductor.",
      "{n} (booked by {b})": "{n} (reservado por {b})",
      "Search your pick-up place": "Busca tu lugar de recogida",
      "Where to? (optional)": "¿A dónde? (opcional)",
      "Or choose a driver yourself": "O elige tú un conductor",
      "Send to the nearest driver": "Enviar al conductor más cercano",
      "Any vehicle": "Cualquier vehículo",
      "Send my offer": "Enviar mi oferta",
      "Send, pay cash": "Enviar, pagar en efectivo",
      "Trothen sends your offer to the nearest available driver. If they decline or don't answer within a few minutes, it goes to the next nearest driver by itself (up to 5 drivers). You are told at each step.": "Trothen envía tu oferta al conductor disponible más cercano. Si la rechaza o no responde en unos minutos, pasa sola al siguiente más cercano (hasta 5 conductores). Se te avisa en cada paso.",
      "Offer sent to the nearest driver": "Oferta enviada al conductor más cercano",
      "If this driver declines or doesn't answer, Trothen sends it to the next nearest driver by itself. You are told at each step.": "Si este conductor rechaza o no responde, Trothen la envía sola al siguiente más cercano. Se te avisa en cada paso.",
      "Busy: on a ride": "Ocupado: en un viaje",
      "Available": "Disponible",
      "Not available": "No disponible",
      "You get no new requests until this ride ends.": "No recibes nuevas solicitudes hasta que termine este viaje.",
      "Riders near you see you on their map and can send you a request.": "Los pasajeros cercanos te ven en su mapa y pueden enviarte una solicitud.",
      "Riders can't see you. Switch to Available when you are ready to drive.": "Los pasajeros no te ven. Cambia a Disponible cuando estés listo para conducir.",
      "Set to not available": "Poner no disponible",
      "Set to available": "Poner disponible",
      "Amount": "Monto",
      "Where to? (optional) Search a place, e.g. Red Light": "¿A dónde? (opcional) Busca un lugar, p. ej. Red Light",
      "Where you tell the driver": "Donde le digas al conductor",
      "Finding where you are…": "Buscando dónde estás…",
      "Pin where you are first: use your location, or choose it on the map": "Primero marca dónde estás: usa tu ubicación o elígela en el mapa",
      "Looking for drivers near you…": "Buscando conductores cerca de ti…",
      "Your fare offer": "Tu oferta de tarifa",
      "at least {m}": "al menos {m}",
      "Offer and request": "Ofrecer y pedir",
      "{n} driver near you": "{n} conductor cerca de ti",
      "{n} drivers near you": "{n} conductores cerca de ti",
      "No drivers near you right now": "No hay conductores cerca de ti ahora",
      "Updates every 10 seconds": "Se actualiza cada 10 segundos",
      "You haven't said where you are going, so offer a fare. The driver accepts it, or suggests another; then you see them coming. Tell the driver where you are going when they arrive. For a fixed fare instead, add where you are going above.": "No has dicho a dónde vas, así que ofrece una tarifa. El conductor la acepta o sugiere otra; luego lo ves llegar. Dile al conductor a dónde vas cuando llegue. Para una tarifa fija, añade arriba a dónde vas.",
      "No drivers are online near you right now. This map keeps looking, every 10 seconds.": "No hay conductores en línea cerca de ti ahora. Este mapa sigue buscando cada 10 segundos.",
      "You": "Tú",
      "The rider did not pin a destination: ask them where they are going.": "El pasajero no marcó un destino: pregúntale a dónde va.",
      "Name of the pick-up place": "Nombre del lugar de recogida",
      "Name of the place you are going": "Nombre del lugar al que vas",
      "e.g. Red Light Market": "p. ej. Red Light Market",
      "Note for the driver (optional)": "Nota para el conductor (opcional)",
      "e.g. blue gate, I'm wearing red": "p. ej. portón azul, llevo ropa roja",
      "We sent a 6-digit code to {email}. Type it here to start using this email. Until then, your old email stays.": "Enviamos un código de 6 dígitos a {email}. Escríbelo aquí para empezar a usar este correo. Hasta entonces, se mantiene tu correo anterior.",
      "(Test mode: the code is {code}.)": "(Modo de prueba: el código es {code}.)",
      "Confirm email": "Confirmar correo",
      "Your email was not changed. Your old email stays.": "Tu correo no cambió. Se mantiene tu correo anterior.",
      "Your new email is confirmed.": "Tu nuevo correo está confirmado.",
      "That code is not right.": "Ese código no es correcto.",
      "Heading your way…": "Va en camino…",
      "Finding your driver…": "Buscando tu conductor…",
      "Picking up your order…": "Recogiendo tu pedido…",
      "Your driver is here": "Tu conductor llegó",
      "Heading to your destination…": "Rumbo a tu destino…",
      "Take the rider to the drop-off": "Lleva al pasajero al destino",
      "You are at the pick-up": "Estás en el punto de recogida",
      "Head to the pick-up": "Ve al punto de recogida",
      "Trip finished": "Viaje terminado",
      "You have arrived": "Llegaste",
      "The driver is coming to collect it": "El conductor viene a recogerlo",
      "Driver accepted": "Conductor aceptó",
      "Coming to you": "Viene hacia ti",
      "Driver is here": "El conductor llegó",
      "On the way": "En camino",
      "Arrived": "Llegó",
      "Collecting your order": "Recogiendo tu pedido",
      "Picked up": "Recogido",
      "Heading your way": "Va en camino",
      "Delivered": "Entregado",
      "A driver will accept soon": "Un conductor aceptará pronto",
      "Waiting for the driver's location": "Esperando la ubicación del conductor",
      "Last seen": "Visto hace",
      "min ago": "min",
      "a while ago": "un rato",
      "Waiting for the rider": "Esperando al pasajero",
      "Meet your driver at the pick-up": "Encuentra a tu conductor en el punto de recogida",
      "Live": "En vivo",
      "Arrives": "Llega",
      "Top-rated driver": "Conductor muy bien valorado",
      "trips": "viajes",
      "jobs": "trabajos",
      "Send a message": "Enviar un mensaje",
      "Share trip": "Compartir viaje",
      "Trip details": "Detalles del viaje",
      "Your PIN and trip details": "Tu PIN y los detalles del viaje",
      "Delivery details": "Detalles de la entrega",
      "Your PIN": "Tu PIN",
      "Drop-off code": "Código de entrega",
      "Your PIN: give it to the driver when you get in, after checking the plate.": "Tu PIN: dáselo al conductor al subir, después de revisar la placa.",
      "Store": "Tienda",
      "Destination": "Destino",
      "Delivery to": "Entrega en",
      "More ways to reach them": "Otras formas de contactarle",
      "Emergency": "Emergencia",
      "Help with this": "Ayuda con este",
      "ride": "viaje",
      "delivery": "entrega",
      "Emergency: alert the Trothen team": "Emergencia: avisar al equipo de Trothen",
      "Report a problem with this ride": "Informar un problema con este viaje",
      "Ask Trothen support": "Preguntar al soporte de Trothen",
      "For a problem with the goods, open the order in My Orders and choose Report a problem.": "Para un problema con los productos, abre el pedido en Mis pedidos y elige Informar un problema.",
      "Help": "Ayuda",
      "Show more or less": "Mostrar más o menos",
      "Loading…": "Cargando…",
      "The map couldn't load. The status below still updates.": "El mapa no se pudo cargar. El estado de abajo se sigue actualizando.",
      "{n} min away": "a {n} min",
      "Your ride, live": "Tu viaje, en vivo",
      "Your delivery, live": "Tu entrega, en vivo",
      "Map": "Mapa",
      "The position comes from the driver's phone while this is open and their Trothen page is on. It stops when the trip or delivery ends.": "La posición viene del teléfono del conductor mientras esto está abierto y su página de Trothen está encendida. Se detiene cuando termina el viaje o la entrega.",
      "Now": "Ahora",
      "Pick-up: search a place, e.g. ELWA Junction": "Recogida: busca un lugar, p. ej. ELWA Junction",
      "Where to? Search a place, e.g. Red Light": "¿A dónde? Busca un lugar, p. ej. Red Light",
      "Name of the place": "Nombre del lugar",
      "Note for the driver": "Nota para el conductor",
      "Pin on the map": "Punto en el mapa",
      "Step": "Paso",
      "Too many wrong passwords. Please wait 15 minutes and try again.": "Demasiadas contraseñas incorrectas. Espera 15 minutos e inténtalo de nuevo.",
      'To change your email, enter your password, or type CHANGE.': 'Para cambiar tu correo electrónico, escribe tu contraseña o escribe CHANGE.',
      'Password or CHANGE': 'Contraseña o CHANGE',
      'Enter your current password.': 'Escribe tu contraseña actual.',
      'Current password': 'Contraseña actual',
      '(it must be at least a day later).': '(debe ser al menos un día después).',
      'A phone number has 8 to 15 digits, with the country code if you have one.': 'Un número de teléfono tiene de 8 a 15 dígitos, con el código del país si lo tienes.',
      'A phone number has only digits, spaces and +.': 'Un número de teléfono solo tiene dígitos, espacios y +.',
      'Choose a date from': 'Elige una fecha a partir del',
      'Choose a date up to': 'Elige una fecha hasta el',
      'Choose a real date from the calendar.': 'Elige una fecha real del calendario.',
      'Enter a number.': 'Escribe un número.',
      'Enter a real email address, like name@example.com.': 'Escribe un correo real, como nombre@ejemplo.com.',
      'Enter a real phone number.': 'Escribe un número de teléfono real.',
      'Enter a whole number.': 'Escribe un número entero.',
      'Please check the field marked in red first.': 'Revisa primero el campo marcado en rojo.',
      'Please type something real.': 'Escribe algo real, por favor.',
      'Please use plain text, without < > tags or code.': 'Usa texto normal, sin etiquetas < > ni código.',
      'Please use words, not only numbers, symbols or emoji.': 'Usa palabras, no solo números, símbolos o emojis.',
      'The largest is': 'El máximo es',
      'The smallest is': 'El mínimo es',
      'This date has passed. Choose today or a later day.': 'Esta fecha ya pasó. Elige hoy o un día posterior.',
      'This has hidden characters. Please type it again.': 'Tiene caracteres ocultos. Escríbelo de nuevo.',
      'Use at most 2 decimals, like 12.50.': 'Usa como máximo 2 decimales, como 12.50.',
      'Use letters only (spaces, hyphens and apostrophes are fine).': 'Usa solo letras (se permiten espacios, guiones y apóstrofos).',
      "This date can't be before": 'Esta fecha no puede ser anterior al',
      "This can't be below zero.": 'No puede ser menor que cero.',
      "This date can't be in the future.": 'Esta fecha no puede estar en el futuro.',
    });
  } catch (e) { /* English stays */ }
  const fmt = (iso) => { try { return new Date(iso + 'T12:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return iso; } };

  // Each date field: the earliest and latest day that make sense ("today" counts as allowed).
  //   [min, max] as functions; "link" = the field it must not be before.
  const DATE_RULES = {
    'arr-date': [() => day(0), () => years(1)],
    'pj-date': [() => day(0), () => day(180)],
    'job-date': [() => day(0), () => years(1)],
    'rt-in': [() => day(0), () => years(1)],
    'rt-out': [() => day(1), () => years(1), 'rt-in', 1],
    'rt-move': [() => day(0), () => years(1)],
    'rd-exp': [() => day(0), () => years(20)],
    'rd-ins': [() => day(0), () => years(20)],
    'rd-rw': [() => day(0), () => years(20)],
    'set-prov-license-expiry': [() => day(0), () => years(20)],
    'set-prov-insurance-expiry': [() => day(0), () => years(20)],
    'gf-sale-end': [() => day(0), () => years(1)],
    'gf-expiry': [() => day(0), () => years(20)],
    'df-date': [() => years(-10), () => years(1)],
    'df-until': [() => years(-10), () => years(3), 'df-date', 0],
    'tf-bought': [() => years(-60), () => day(0)],
    'tf-service': [() => years(-5), () => years(20), 'tf-bought', 0],
    'ef-date': [() => years(-10), () => day(0)],
  };
  // Other date fields, by what their name says.
  function guessDateRule(el) {
    const k = `${el.id} ${el.name || ''}`.toLowerCase();
    const m = /^(.*?)(from|to)$/.exec(el.id || '');
    if (m && m[2] === 'to') return [() => years(-30), () => years(5), document.getElementById(m[1] + 'from') ? m[1] + 'from' : null, 0];
    if (/-from$|filter|report|range/.test(k)) return [() => years(-30), () => years(5)];
    if (/expir|valid|until|due|renew|ends?$|end-|deadline/.test(k)) return [() => day(0), () => years(20)];
    if (/birth|dob|bought|paid|spent|issued|purchase/.test(k)) return [() => years(-100), () => day(0)];
    if (/check|book|prefer|schedule|start|move|visit|appoint/.test(k)) return [() => day(0), () => years(1)];
    return [() => years(-30), () => years(30)];
  }

  const MARKUP = /<\/?[a-z][a-z0-9-]*(\s[^<>]*)?\/?>|<[!?][^<>]*>|javascript\s*:/i;
  const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/;
  const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[\p{L}]{2,63}$/u;
  const PERSON = /^[\p{L}][\p{L}\s'.\-]*$/u;
  const NUMERIC_KIND = /code|number|plate|zip|postal|pin|otp|iban|swift|routing|account-no|acct|card|amount|price|qty|quantity|phone|tel|mobile|momo|cost|fee|rate|budget|tip|stock|search|filter|find|url|link|website|email|serial|licen[cs]e-?no|tax-?id|time|date|lat|lng|radius|km|miles|count|size|percent|pct|min|max/;
  const WORDY_KIND = /name|address|city|town|title|desc|note|message|reason|landmark|subject|vendor|community|relationship|label|company|store|brand|bio|about|cover|comment|review|headline|rules|where|directions|area|place/;
  // Fields where a PERSON's name is typed (letters only). Business, store, good and tool names can have numbers.
  const PERSON_IDS = /^(auth-name|signup-name|contact-name|careers-name|advertise-name|sales-name|golive-admin-name|loc-admin-name|set-admin-name|set-cust-name|set-prov-name|verification-legal-name-input|guarantor-\d+-name)$/;
  const isPersonName = (el) => PERSON_IDS.test(el.id || '') || (el.getAttribute('autocomplete') || '') === 'name' && el.dataset.vPerson !== undefined;
  const kindOf = (el) => `${el.id} ${el.name || ''} ${el.getAttribute('placeholder') || ''}`.toLowerCase();

  // An input inside a table with no label of its own is named after its column and row
  // ("Per km, Motorbike"), so a screen reader can say what it is (WCAG 1.3.1 / 4.1.2).
  function nameFromTable(el) {
    const wrap = el.closest('label');
    if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`) || (wrap && wrap.innerText.trim())) return;
    if (wrap && wrap.closest('.switch-row')) { const t = wrap.closest('.switch-row').querySelector('.switch-label'); if (t && t.innerText.trim()) { el.setAttribute('aria-label', t.innerText.trim().slice(0, 80)); return; } }
    const td = el.closest('td, th'); const tr = td && td.parentElement; const table = tr && tr.closest('table');
    if (!table) { const ph = el.getAttribute('placeholder') || el.title; if (ph) el.setAttribute('aria-label', ph); return; }
    const idx = [...tr.children].indexOf(td);
    const head = table.querySelector('thead tr') || table.querySelector('tr');
    const col = head && head !== tr && head.children[idx] ? head.children[idx].innerText.trim() : '';
    const first = tr.children[0] && tr.children[0] !== td ? tr.children[0].innerText.trim().split('\n')[0] : '';
    const name = [col, first].filter(Boolean).join(', ') || el.getAttribute('placeholder') || '';
    if (name) el.setAttribute('aria-label', name.slice(0, 80));
  }
  function enhance(el) {
    if (el.__vEnh) return; el.__vEnh = true;
    try { nameFromTable(el); } catch (e) { /* never block the page */ }
    const type = (el.getAttribute('type') || el.type || '').toLowerCase();
    const k = kindOf(el);
    if (type === 'date') {
      const r = DATE_RULES[el.id] || guessDateRule(el);
      if (!el.getAttribute('min')) el.setAttribute('min', r[0]());
      if (!el.getAttribute('max')) el.setAttribute('max', r[1]());
      if (r[2]) el.dataset.vAfter = r[2] + '|' + (r[3] || 0);
      return;
    }
    if (type === 'email' || /e-?mail/.test(el.id || '')) { el.setAttribute('autocomplete', el.getAttribute('autocomplete') || 'email'); el.setAttribute('inputmode', 'email'); el.spellcheck = false; el.autocapitalize = 'off'; if (!el.maxLength || el.maxLength < 0) el.maxLength = 254; return; }
    if (type === 'tel' || (/phone|mobile|momo-?n|whatsapp/.test(k) && type !== 'checkbox' && type !== 'radio' && type !== 'hidden')) { el.setAttribute('inputmode', 'tel'); if (!el.getAttribute('autocomplete')) el.setAttribute('autocomplete', 'tel'); if (!el.maxLength || el.maxLength < 0) el.maxLength = 20; return; }
    if (type === 'number') {
      if (/price|amount|fee|cost|budget|tip|value|total|discount|pay|wage|salary|fare|deposit/.test(k)) { if (el.getAttribute('min') === null) el.setAttribute('min', '0'); if (!el.getAttribute('step')) el.setAttribute('step', '0.01'); el.setAttribute('inputmode', 'decimal'); }
      else if (/qty|quantity|stock|count|guests|rooms|nights|months|seats/.test(k)) { if (el.getAttribute('min') === null) el.setAttribute('min', '0'); if (!el.getAttribute('step')) el.setAttribute('step', '1'); el.setAttribute('inputmode', 'numeric'); }
      return;
    }
    if (el.tagName === 'TEXTAREA') { if (!el.maxLength || el.maxLength < 0) el.maxLength = 5000; return; }
    if (['text', 'search', ''].includes(type)) {
      if (!el.maxLength || el.maxLength < 0) el.maxLength = /search|find|filter/.test(k) ? 120 : 200;
      if (PERSON_IDS.test(el.id || '') && !el.getAttribute('autocomplete')) el.setAttribute('autocomplete', 'name');
    }
  }

  // What is wrong with this field, in words, or null.
  function problem(el) {
    if (el.disabled || el.readOnly) return null;
    const type = (el.getAttribute('type') || el.type || '').toLowerCase();
    if (['password', 'hidden', 'checkbox', 'radio', 'file', 'submit', 'button', 'range', 'color'].includes(type)) return null;
    const v = String(el.value || '');
    if (!v.trim()) return null; // required fields are checked by the form itself
    const k = kindOf(el);
    if (type === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return T('Choose a real date from the calendar.');
      const min = el.getAttribute('min'), max = el.getAttribute('max');
      if (el.dataset.vAfter) { const [id, gap] = el.dataset.vAfter.split('|'); const o = document.getElementById(id); if (o && o.value && v < (gap === '1' ? new Date(Date.parse(o.value) + 864e5).toISOString().slice(0, 10) : o.value)) return T('This date can\'t be before') + ' ' + fmt(o.value) + (gap === '1' ? ' ' + T('(it must be at least a day later).') : '.'); }
      if (min && v < min) return min === day(0) ? T('This date has passed. Choose today or a later day.') : T('Choose a date from') + ' ' + fmt(min) + '.';
      if (max && v > max) return max === day(0) ? T('This date can\'t be in the future.') : T('Choose a date up to') + ' ' + fmt(max) + '.';
      return null;
    }
    if (type === 'number') {
      if (el.validity && el.validity.badInput) return T('Enter a number.');
      const n = Number(v);
      if (!Number.isFinite(n)) return T('Enter a number.');
      if (el.getAttribute('min') !== null && n < Number(el.getAttribute('min'))) return Number(el.getAttribute('min')) === 0 ? T('This can\'t be below zero.') : T('The smallest is') + ' ' + el.getAttribute('min') + '.';
      if (el.getAttribute('max') !== null && el.getAttribute('max') !== '' && n > Number(el.getAttribute('max'))) return T('The largest is') + ' ' + el.getAttribute('max') + '.';
      if (el.getAttribute('step') === '1' && !Number.isInteger(n)) return T('Enter a whole number.');
      if (el.getAttribute('step') === '0.01' && Math.round(n * 100) !== n * 100 && Math.abs(Math.round(n * 100) - n * 100) > 1e-6) return T('Use at most 2 decimals, like 12.50.');
      return null;
    }
    if (CONTROL.test(v)) return T('This has hidden characters. Please type it again.');
    if (MARKUP.test(v)) return T('Please use plain text, without < > tags or code.');
    if (type === 'email' || /(^|-)e-?mail($|-)/.test(el.id || '')) return EMAIL.test(v.trim()) && !/\.\./.test(v) ? null : T('Enter a real email address, like name@example.com.');
    if (type === 'tel' || /phone|mobile|momo-?n|whatsapp/.test(k)) {
      if (!/^[0-9+()\-.\s]+$/.test(v.trim())) return T('A phone number has only digits, spaces and +.');
      const d = v.replace(/\D/g, '');
      if (d.length < 8 || d.length > 15) return T('A phone number has 8 to 15 digits, with the country code if you have one.');
      if (/^(\d)\1+$/.test(d)) return T('Enter a real phone number.');
      return null;
    }
    if (isPersonName(el)) {
      const s = v.trim().replace(/\s+/g, ' ');
      if (s.length < 2 || !PERSON.test(s) || !/\p{L}{2,}/u.test(s)) return T('Use letters only (spaces, hyphens and apostrophes are fine).');
      return null;
    }
    if ((el.tagName === 'TEXTAREA' || WORDY_KIND.test(k)) && !NUMERIC_KIND.test(k)) {
      const s = v.trim();
      if (s.length >= 2 && !/(\p{L}.*){2}/u.test(s)) return T('Please use words, not only numbers, symbols or emoji.');
      if (/^(.)\1{3,}$/u.test(s.replace(/\s/g, ''))) return T('Please type something real.');
    }
    return null;
  }

  function hintFor(el) {
    let h = el.__vHint;
    if (!h) {
      h = document.createElement('div'); h.className = 'v-hint'; h.setAttribute('role', 'alert');
      h.id = (el.id || 'f' + Math.random().toString(36).slice(2)) + '-vhint';
      el.insertAdjacentElement('afterend', h); el.__vHint = h;
      const d = el.getAttribute('aria-describedby'); el.setAttribute('aria-describedby', d ? d + ' ' + h.id : h.id);
    }
    return h;
  }
  function check(el, show) {
    const why = problem(el);
    if (why) { el.setAttribute('aria-invalid', 'true'); if (show) { const h = hintFor(el); h.textContent = why; h.hidden = false; } }
    else { if (el.getAttribute('aria-invalid') === 'true') el.removeAttribute('aria-invalid'); if (el.__vHint) { el.__vHint.textContent = ''; el.__vHint.hidden = true; } }
    return !why;
  }

  const FIELDS = 'input, textarea';
  function scan(root) { (root.querySelectorAll ? root.querySelectorAll(FIELDS) : []).forEach(enhance); if (root.matches && root.matches(FIELDS)) enhance(root); }

  document.addEventListener('focusin', (e) => { if (e.target.matches && e.target.matches(FIELDS)) enhance(e.target); }, true);
  document.addEventListener('focusout', (e) => { if (e.target.matches && e.target.matches(FIELDS)) check(e.target, true); }, true);
  document.addEventListener('change', (e) => {
    if (!(e.target.matches && e.target.matches(FIELDS))) return;
    check(e.target, true);
    // a linked date ("check-out after check-in") is checked again when the first one changes
    document.querySelectorAll('[data-v-after]').forEach(o => { if (o.dataset.vAfter.split('|')[0] === e.target.id && o.value) check(o, true); });
  }, true);
  document.addEventListener('input', (e) => { const el = e.target; if (el.getAttribute && el.getAttribute('aria-invalid') === 'true') check(el, true); }, true);

  // A button that sends something is held back while a filled-in field next to it is wrong.
  const SENDS = /^(save|submit|send|post|book|confirm|pay|add|create|continue|next|request|apply|publish|update|place|agree|finish|done|propose|list|sell|register|sign)/i;
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest && e.target.closest('button, input[type=submit]');
    if (!b || b.disabled || b.dataset.vSkip !== undefined) return;
    const label = (b.innerText || b.value || '').trim();
    if (!(b.type === 'submit' || SENDS.test(label) || /confirm-btn|btn-primary|btn-sm-primary/.test(b.className))) return;
    const box = b.closest('form, .modal, .panel, .card, .form-section, [role=dialog]') || null;
    if (!box) return;
    const bad = [...box.querySelectorAll(FIELDS)].filter(el => el.offsetParent !== null && !check(el, true));
    if (!bad.length) return;
    e.preventDefault(); e.stopImmediatePropagation();
    try { bad[0].focus({ preventScroll: false }); bad[0].scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (x) {}
    if (typeof window.showToast === 'function') window.showToast(T('Please check the field marked in red first.') + ' ' + (problem(bad[0]) || ''));
  }, true);

  const start = () => {
    scan(document);
    try { new MutationObserver((ms) => { for (const m of ms) m.addedNodes.forEach(n => { if (n.nodeType === 1) scan(n); }); }).observe(document.body, { childList: true, subtree: true }); } catch (e) {}
    if (!document.getElementById('v-hint-style')) {
      const st = document.createElement('style'); st.id = 'v-hint-style';
      st.textContent = '.v-hint{color:#B42318;font-size:12.5px;line-height:1.4;margin:4px 0 2px;}.v-hint[hidden]{display:none}[aria-invalid="true"]{border-color:#D92D20 !important;box-shadow:0 0 0 3px rgba(217,45,32,.12) !important;}@media (prefers-color-scheme: dark){.v-hint{color:#FDA29B}}';
      document.head.appendChild(st);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.trothenCheckField = (el) => check(el, true);
})();
