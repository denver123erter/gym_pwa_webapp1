const http = require('http');

const PORT = 3000;

function makeRequest(path, method = 'GET', body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const postData = body ? (typeof body === 'string' ? body : JSON.stringify(body)) : '';
    
    const options = {
      hostname: 'localhost',
      port: PORT,
      path: path,
      method: method,
      headers: {
        ...headers
      }
    };

    if (body) {
      if (typeof body === 'string') {
        options.headers['Content-Type'] = 'application/x-www-form-urlencoded';
        options.headers['Content-Length'] = Buffer.byteLength(postData);
      } else {
        options.headers['Content-Type'] = 'application/json';
        options.headers['Content-Length'] = Buffer.byteLength(postData);
      }
    }

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: data
        });
      });
    });

    req.on('error', (err) => { reject(err); });
    if (body) req.write(postData);
    req.end();
  });
}

async function runTests() {
  console.log("Starting End-to-End Integration Tests...\n");

  try {
    const sqlite3 = require('sqlite3').verbose();
    const db = new sqlite3.Database('./gym.db');
    await new Promise((resolve, reject) => {
      db.run("DELETE FROM connections", (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
    db.close();

    // --- TEST 1: Login as Trainer ---
    console.log("Step 1: Logging in as trainer1...");
    const trainerLoginRes = await makeRequest('/login', 'POST', 'username=trainer1&password=password123');
    
    if (trainerLoginRes.status !== 302) {
      throw new Error(`Trainer login failed. Status code: ${trainerLoginRes.status}`);
    }
    
    // Extract session cookie
    const trainerCookieHeader = trainerLoginRes.headers['set-cookie'];
    if (!trainerCookieHeader) {
      throw new Error("No session cookie set for trainer login.");
    }
    const trainerCookie = trainerCookieHeader[0].split(';')[0];
    console.log(`Successfully logged in as trainer1! Session cookie obtained: ${trainerCookie.substring(0, 25)}...\n`);

    // --- TEST 2: Search and add client1 ---
    console.log("Step 2: Trainer sending connection request to client1...");
    const addClientRes = await makeRequest('/trainer/add-client', 'POST', 'client_username=client1', {
      'Cookie': trainerCookie
    });

    if (addClientRes.status !== 302) {
      throw new Error(`Failed to add client. Status code: ${addClientRes.status}`);
    }
    console.log("Successfully sent connection request to client1!\n");

    // --- TEST 3: Login as Client to accept ---
    console.log("Step 3: Logging in as client1...");
    const clientLoginRes = await makeRequest('/login', 'POST', 'username=client1&password=password123');
    if (clientLoginRes.status !== 302) {
      throw new Error(`Client login failed. Status code: ${clientLoginRes.status}`);
    }
    const clientCookieHeader = clientLoginRes.headers['set-cookie'];
    const clientCookie = clientCookieHeader[0].split(';')[0];
    console.log(`Successfully logged in as client1! Session cookie obtained: ${clientCookie.substring(0, 25)}...\n`);

    // --- TEST 4: Client fetches dashboard to find pending connection ID ---
    console.log("Step 4: Client fetching dashboard to retrieve pending request ID...");
    const clientDashboardRes = await makeRequest('/dashboard', 'GET', null, { 'Cookie': clientCookie });
    const connIdMatch = clientDashboardRes.body.match(/name="connection_id" value="(\d+)"/);
    if (!connIdMatch) {
      throw new Error("Could not find pending connection_id in client dashboard.");
    }
    const connectionId = connIdMatch[1];
    console.log(`Pending request found! connection_id = ${connectionId}`);

    // --- TEST 5: Client accepts request ---
    console.log(`Step 5: Client accepting connection request (ID: ${connectionId})...`);
    const acceptRes = await makeRequest('/client/accept-request', 'POST', `connection_id=${connectionId}`, {
      'Cookie': clientCookie
    });
    if (acceptRes.status !== 302) {
      throw new Error(`Failed to accept invitation. Status: ${acceptRes.status}`);
    }
    console.log("Successfully accepted connection request!\n");

    // --- TEST 6: Trainer adds Workout item ---
    console.log("Step 6: Trainer adding workout exercise to client1's plan...");
    // client1 is user ID 2 (seeded)
    const client1Id = "2";
    const workoutPayload = "day_of_week=Monday&exercise_name=Bench+Press&sets=4&reps=10&weight=185+lbs&notes=Focus+on+form";
    const addWorkoutRes = await makeRequest(`/trainer/client/${client1Id}/workout/add`, 'POST', workoutPayload, {
      'Cookie': trainerCookie
    });
    if (addWorkoutRes.status !== 302) {
      throw new Error(`Failed to add workout. Status: ${addWorkoutRes.status}`);
    }
    console.log("Workout exercise assigned successfully!\n");

    // --- TEST 7: Trainer adds Diet item ---
    console.log("Step 7: Trainer adding diet meal to client1's plan...");
    const dietPayload = "day_of_week=Monday&meal_time=Breakfast&food_item=6+Scrambled+Eggs+and+Oats&calories=600+kcal&notes=Eat+immediately+after+waking";
    const addDietRes = await makeRequest(`/trainer/client/${client1Id}/diet/add`, 'POST', dietPayload, {
      'Cookie': trainerCookie
    });
    if (addDietRes.status !== 302) {
      throw new Error(`Failed to add diet item. Status: ${addDietRes.status}`);
    }
    console.log("Diet meal assigned successfully!\n");

    // --- TEST 8: Trainer sends chat message ---
    console.log("Step 8: Trainer sending private chat message to client1...");
    const chatPayload = { message: "Hello! Here is your new workout and diet routine. Let me know if you have questions!" };
    const sendChatRes = await makeRequest(`/api/chat/${client1Id}/send`, 'POST', chatPayload, {
      'Cookie': trainerCookie
    });
    const chatJson = JSON.parse(sendChatRes.body);
    if (!chatJson.success) {
      throw new Error(`Failed to send chat. Res: ${sendChatRes.body}`);
    }
    console.log("Chat message sent securely!\n");

    // --- TEST 9: Client views Workout & Diet & Chat ---
    console.log("Step 9: Client verifying their plans and chat message...");
    const getWorkoutRes = await makeRequest('/client/workout', 'GET', null, { 'Cookie': clientCookie });
    if (getWorkoutRes.status !== 200) {
      throw new Error(`Failed to load workout page. Status: ${getWorkoutRes.status}`);
    }
    if (!getWorkoutRes.body.includes('Bench Press')) {
      throw new Error("Client cannot find assigned workout 'Bench Press' on workout page!");
    }
    console.log("Verified: Client can view assigned workouts.");

    const getDietRes = await makeRequest('/client/diet', 'GET', null, { 'Cookie': clientCookie });
    if (getDietRes.status !== 200) {
      throw new Error(`Failed to load diet page. Status: ${getDietRes.status}`);
    }
    if (!getDietRes.body.includes('6 Scrambled Eggs and Oats')) {
      throw new Error("Client cannot find assigned diet meal on diet page!");
    }
    console.log("Verified: Client can view assigned diet schedule.");

    // Retrieve trainer ID (trainer1 is seeded as user ID 3)
    const trainer1Id = "3";
    const getChatRes = await makeRequest(`/api/chat/${trainer1Id}/messages`, 'GET', null, { 'Cookie': clientCookie });
    if (getChatRes.status !== 200) {
      throw new Error(`Failed to fetch messages. Status: ${getChatRes.status}`);
    }
    const chatData = JSON.parse(getChatRes.body);
    const lastMessage = chatData.messages[chatData.messages.length - 1];
    if (lastMessage.message !== "Hello! Here is your new workout and diet routine. Let me know if you have questions!") {
      throw new Error(`Last message mismatch. Received: ${lastMessage.message}`);
    }
    console.log("Verified: Client received private chat message successfully!");

    console.log("\n==============================================");
    console.log("🎉 ALL TESTS PASSED SUCCESSFULLY! 🎉");
    console.log("==============================================");
    process.exit(0);

  } catch (error) {
    console.error("\n❌ TEST FAILED:", error);
    process.exit(1);
  }
}

runTests();
