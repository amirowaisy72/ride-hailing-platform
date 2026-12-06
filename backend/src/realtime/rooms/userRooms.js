const joinUserRooms = (socket) => {
    const { id, role } = socket.user;

    socket.join(`user:${id}`);

    if (role === "DRIVER") {
        socket.join(`driver:${id}`);
    }

    if (role === "PASSENGER") {
        socket.join(`passenger:${id}`);
    }

    // Admin ride alerts + live map (Update 2/3, 5 Dec 2026): every
    // admin socket joins the shared admin room so a new-ride alert
    // reaches the dashboard on ANY page, and driver location updates
    // can stream to the live map.
    if (role === "ADMIN") {
        socket.join("admin:alerts");
    }

    console.log(`User ${id} joined ${role} rooms`);
};

module.exports = { joinUserRooms };